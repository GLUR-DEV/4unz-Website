// Tests for src/worker.mjs. Turnstile, email, the rate limit and the static assets are all faked,
// so nothing is really sent.

// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { validate } from '../src/worker.mjs';

const good = { name: 'Sam', email: 'sam@example.co.nz', phone: '', product: 'Torch', message: 'Hi\nthere', token: 't', website: '' };

// Makes a fake env and collects emails in sent. Also replaces the global fetch, so Turnstile
// answers with the value of human.
function setup({ human = true, limit = true, sendError, secret = 's' } = {}) {
  const sent = [];
  globalThis.fetch = async () => Response.json({ success: human });
  return { sent, env: {
    TURNSTILE_SECRET_KEY: secret,
    ENQUIRY_LIMIT: { limit: async () => ({ success: limit }) },
    EMAIL: { send: async (m) => { if (sendError) throw sendError; sent.push(m); } },
    ASSETS: { fetch: async () => new Response('asset', { status: 404 }) }
  } };
}
// A request like the one enquiry.js sends. A string body goes as it is, to test bad input.
const post = (body, headers = {}, method = 'POST') => new Request('https://4unz.com/api/enquiry', {
  method, headers: { Origin: 'https://4unz.com', 'Content-Type': 'application/json', ...headers },
  ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) })
});

test('sends a valid enquiry, with replies going to the customer', async () => {
  const { env, sent } = setup();
  const res = await worker.fetch(post(good), env);
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'just4unz@gmail.com');
  assert.deepEqual(sent[0].replyTo, { email: 'sam@example.co.nz', name: 'Sam' });
  assert.equal(sent[0].subject, 'Website enquiry: Torch');
  assert.match(sent[0].text, /Hi\nthere/);
});

test('product and phone are optional', async () => {
  const { env, sent } = setup();
  assert.equal((await worker.fetch(post({ ...good, product: '' }), env)).status, 200);
  assert.equal(sent[0].subject, 'Website enquiry: General');
});

test('line breaks cannot be smuggled into the subject or name', async () => {
  const { env, sent } = setup();
  await worker.fetch(post({ ...good, product: 'A\r\nBcc: x@y.z', name: 'S\nT' }), env);
  assert.equal(sent[0].subject, 'Website enquiry: A Bcc: x@y.z');
  assert.equal(sent[0].replyTo.name, 'S T');
});

test('reports missing, badly formed and over-long fields', () => {
  assert.deepEqual(Object.keys(validate({}).errors), ['name', 'email', 'message']);
  assert.deepEqual(Object.keys(validate({ ...good, name: 5 }).errors), ['name']);
  for (const email of ['nope', 'a@b', 'a b@c.nz', 'a@b.nz, c@d.nz', '<a@b.nz>']) {
    assert.ok(validate({ ...good, email }).errors.email, email);
  }
  assert.ok(validate({ ...good, message: 'x'.repeat(4001) }).errors.message);
  assert.deepEqual(validate(good).errors, {});
});

// Each row: what is wrong, the request, the setup options and the expected status.
for (const [name, request, options, status] of [
  ['bad fields', post({ ...good, email: '' }), {}, 422],
  ['a failed spam check', post(good), { human: false }, 403],
  ['a missing spam token', post({ ...good, token: undefined }), {}, 403],
  ['another website', post(good, { Origin: 'https://evil.example' }), {}, 403],
  ['too many requests', post(good), { limit: false }, 429],
  ['a missing secret key', post(good), { secret: '' }, 500],
  ['an email failure', post(good), { sendError: new Error('x') }, 502],
  ['broken JSON', post('{'), {}, 400],
  ['a JSON null', post('null'), {}, 400],
  ['a huge body', post({ ...good, extra: 'x'.repeat(20001) }), {}, 413],
  ['a plain form post', post('a=b', { 'Content-Type': 'text/plain' }), {}, 415],
  ['GET', post(null, {}, 'GET'), {}, 405]
]) {
  test(`sends nothing for ${name} (${status})`, async () => {
    const { env, sent } = setup(options);
    assert.equal((await worker.fetch(request, env)).status, status);
    assert.equal(sent.length, 0);
  });
}

test('the hidden trap says ok but sends nothing', async () => {
  const { env, sent } = setup();
  assert.equal((await worker.fetch(post({ ...good, website: 'http://spam' }), env)).status, 200);
  assert.equal(sent.length, 0);
});

test('other addresses fall through to the static 404 page', async () => {
  assert.equal((await worker.fetch(new Request('https://4unz.com/nope'), setup().env)).status, 404);
});
