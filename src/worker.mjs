// The website itself is static (public/). This Worker only runs for:
//   POST /api/enquiry   checks an enquiry from the contact form and emails it to 4u Ltd
//   anything that matches no file: hands back to the static assets, which answer with 404.html
//
// Settings live in wrangler.jsonc. The one secret, TURNSTILE_SECRET_KEY, is set with
// `npx wrangler secret put TURNSTILE_SECRET_KEY` (or in .dev.vars when running locally).

const MAIL_TO = 'just4unz@gmail.com';          // must match destination_address in wrangler.jsonc
const MAIL_FROM = { email: 'website@4unz.com', name: '4unz.com enquiries' };

const MAX_BODY = 20000;                        // characters, comfortably above every field at its limit
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Keep the limits in step with the maxlength attributes in index.html.
const FIELDS = {
  name: { max: 100, required: 'Please enter your name.' },
  email: { max: 254, required: 'Please enter your email address.' },
  phone: { max: 40 },
  product: { max: 120 },
  message: { max: 4000, required: 'Please enter a message.', multiline: true }
};
// One plain address only: no spaces, commas, quotes or angle brackets.
const EMAIL_PATTERN = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/;

// _headers only applies to static files, so the API sets its own.
function reply(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Strict-Transport-Security': 'max-age=31536000',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...extra
    }
  });
}

// Removes control characters. Line breaks survive only in the message, so no other field can add
// extra lines to the email or its headers.
function clean(value, multiline) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n');
  return (multiline
    ? text.replace(/[\u0000-\u0009\u000B-\u001F\u007F\u2028\u2029]/g, ' ')
    : text.replace(/[\u0000-\u001F\u007F\u2028\u2029]+/g, ' ')).trim();
}

// Returns the cleaned values and a message for each field with a mistake.
// Exported for test/worker.test.mjs.
export function validate(input) {
  const values = {};
  const errors = {};
  for (const [key, rule] of Object.entries(FIELDS)) {
    const value = clean(input[key], rule.multiline);
    values[key] = value;
    if (!value) {
      if (rule.required) errors[key] = rule.required;
    } else if (value.length > rule.max) {
      errors[key] = `Please keep this under ${rule.max} characters.`;
    }
  }
  if (!errors.email && !EMAIL_PATTERN.test(values.email)) {
    errors.email = 'Please check your email address, for example name@example.co.nz.';
  }
  return { values, errors };
}

// Asks Cloudflare whether the form's spam check token is genuine.
// Throws if the request fails or takes over 8 seconds.
async function passesTurnstile(token, secret, ip) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const response = await fetch(VERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret, response: token, ...(ip && { remoteip: ip }) }),
    signal: AbortSignal.timeout(8000)
  });
  const result = await response.json();
  // Error codes hold no personal details, so they are safe to log.
  if (!result.success) console.warn('Turnstile rejected an enquiry:', result['error-codes']);
  return result.success === true;
}

// The order matters: the spam check and email only happen once the request and fields pass.
// ENQUIRY_LIMIT and EMAIL are bindings set up in wrangler.jsonc.
async function handleEnquiry(request, env) {
  if (request.method !== 'POST') return reply(405, { ok: false, error: 'method' }, { Allow: 'POST' });

  // Only accept the form on this site, not one on somebody else's.
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403, { ok: false, error: 'origin' });
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) {
    return reply(415, { ok: false, error: 'type' });
  }

  const ip = request.headers.get('CF-Connecting-IP') || '';
  const { success: underLimit } = await env.ENQUIRY_LIMIT.limit({ key: ip || 'unknown' });
  if (!underLimit) return reply(429, { ok: false, error: 'busy' }, { 'Retry-After': '60' });

  // Content-Length counts bytes, so this early check is loose. The text is checked again once read.
  if (Number(request.headers.get('Content-Length')) > MAX_BODY * 4) return reply(413, { ok: false, error: 'size' });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return reply(413, { ok: false, error: 'size' });

  let input;
  try { input = JSON.parse(raw); } catch { input = null; }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply(400, { ok: false, error: 'json' });

  // The hidden trap: people never see this field. Say "ok" so the bot learns nothing.
  if (input.website) return reply(200, { ok: true });

  const { values, errors } = validate(input);
  if (Object.keys(errors).length) return reply(422, { ok: false, error: 'fields', fields: errors });

  if (!env.TURNSTILE_SECRET_KEY) {             // never fall back to "no spam check"
    console.error('TURNSTILE_SECRET_KEY is not set');
    return reply(500, { ok: false, error: 'server' });
  }

  try {
    if (!await passesTurnstile(input.token, env.TURNSTILE_SECRET_KEY, ip)) {
      return reply(403, { ok: false, error: 'check' });
    }
    await env.EMAIL.send({
      to: MAIL_TO,
      from: MAIL_FROM,
      replyTo: { email: values.email, name: values.name },
      subject: `Website enquiry: ${values.product || 'General'}`,
      text: [
        `Name:     ${values.name}`,
        `Email:    ${values.email}`,
        `Phone:    ${values.phone || '(not given)'}`,
        `Product:  ${values.product || '(not given)'}`,
        '',
        values.message,
        '',
        '--',
        'Sent from the enquiry form on 4unz.com. Press Reply to answer the customer.'
      ].join('\n')
    });
  } catch (error) {
    // Only the error code or name is logged, never the enquiry itself.
    console.error('Enquiry not sent:', error.code || error.name);
    return reply(502, { ok: false, error: 'server' });
  }
  return reply(200, { ok: true });
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/api/enquiry') return handleEnquiry(request, env);
    return env.ASSETS.fetch(request);
  }
};
