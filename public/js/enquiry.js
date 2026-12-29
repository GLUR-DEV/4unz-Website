// Enquiry form in the Contact section.
//   1. Loads the Turnstile spam check only when the visitor gets near the form.
//   2. On send, shows mistakes under each field and moves the cursor to the first one.
//   3. Posts to /api/enquiry (src/worker.mjs). The form is replaced by a thank-you, or keeps the
//      visitor's text and shows the phone number if it could not be sent.
(function () {
  var form = document.getElementById('enquiryForm');
  if (!form || !window.fetch) return;

  var done = document.getElementById('enquiryDone');
  var failed = document.getElementById('enquiryFailed');
  var button = form.querySelector('button[type="submit"]');
  var buttonText = button.textContent;
  var checkBox = document.getElementById('enquiryCheck');
  var NAMES = ['name', 'email', 'phone', 'product', 'message'];
  var MISSING = {
    name: 'Please enter your name.',
    email: 'Please enter your email address.',
    message: 'Please enter a message.'
  };
  var CHECK_WAIT = 10000;                    // ms to wait for the spam check after Send is pressed
  var SEND_WAIT = 20000;                     // ms before giving up on the server
  var sending = false;
  // The real key only works on 4unz.com. Locally, use Cloudflare's public test key (pairs with .dev.vars).
  var siteKey = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '1x00000000000000000000AA' : form.dataset.sitekey;

  form.noValidate = true;                    // our own messages replace the browser's pop-ups

  /* ---------- Spam check (Turnstile) ---------- */
  var widget = null;
  var requested = false;

  // Adds the Turnstile script once and draws the check in #enquiryCheck.
  function loadCheck() {
    if (requested) return;
    requested = true;
    var script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = function () {
      widget = window.turnstile.render(checkBox, {
        sitekey: siteKey,
        appearance: 'interaction-only',      // stays invisible unless Cloudflare needs a click
        size: 'flexible',
        theme: 'light'
      });
    };
    script.onerror = function () { script.remove(); requested = false; };   // try again on the next send
    document.head.appendChild(script);
  }

  // Resolves with the spam check token, polling until Turnstile has one.
  // Rejects after CHECK_WAIT, including when the script has not loaded.
  function getToken() {
    loadCheck();
    var started = Date.now();
    return new Promise(function (resolve, reject) {
      (function poll() {
        var token = widget !== null && window.turnstile.getResponse(widget);
        if (token) resolve(token);
        else if (Date.now() - started > CHECK_WAIT) reject(new Error('check'));
        else setTimeout(poll, 200);
      })();
    });
  }

  if ('IntersectionObserver' in window) {
    var near = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { near.disconnect(); loadCheck(); }
    }, { rootMargin: '400px 0px' });
    near.observe(form);
  }
  // Also load it when the form gets focus, which covers browsers without IntersectionObserver.
  form.addEventListener('focusin', loadCheck);

  /* ---------- Mistakes ---------- */
  // Shows a message under one field, or clears it when text is empty.
  function setError(name, text) {
    var field = form.elements[name];
    var note = document.getElementById('enquiry-' + name + '-error');
    note.querySelector('span').textContent = text || '';
    note.hidden = !text;
    if (text) {
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', note.id);
    } else {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }

  // Marks all the fields and focuses the first mistake. Returns true if there was one.
  function showErrors(errors) {
    NAMES.forEach(function (name) { setError(name, errors[name]); });
    var first = NAMES.filter(function (name) { return errors[name]; })[0];
    if (first) form.elements[first].focus();
    return !!first;
  }

  // Quick checks in the browser. validate in src/worker.mjs checks every field again.
  function findErrors() {
    var errors = {};
    Object.keys(MISSING).forEach(function (name) {
      if (!form.elements[name].value.trim()) errors[name] = MISSING[name];
    });
    if (!errors.email && !form.elements.email.validity.valid) {
      errors.email = 'Please check your email address, for example name@example.co.nz.';
    }
    return errors;
  }

  // Once a field has been marked, clear the mark as soon as it is edited.
  form.addEventListener('input', function (e) {
    if (e.target.getAttribute('aria-invalid')) setError(e.target.name, '');
  });

  /* ---------- Sending ---------- */
  function setSending(on) {
    sending = on;
    button.setAttribute('aria-disabled', String(on));   // not `disabled`, which would lose keyboard focus
    button.textContent = on ? 'Sending…' : buttonText;
  }

  // Sends the fields, the token and the trap field (website) to the Worker.
  // Resolves with its JSON reply, whatever the HTTP status.
  function post(token) {
    var body = { token: token, website: form.elements.website.value };
    NAMES.forEach(function (name) { body[name] = form.elements[name].value; });
    var abort = new AbortController();
    var timer = setTimeout(function () { abort.abort(); }, SEND_WAIT);
    return fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abort.signal
    }).then(function (response) { return response.json(); })
      .finally(function () { clearTimeout(timer); });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending) return;
    failed.hidden = true;
    if (showErrors(findErrors())) return;

    setSending(true);
    // A missing token, a timeout, a network error or a reply that is not JSON ends up in catch.
    getToken().then(post).then(function (result) {
      setSending(false);
      if (result.ok) {
        form.hidden = true;
        done.hidden = false;
        done.focus({ preventScroll: true });   // screen readers read the thank-you
        done.scrollIntoView({ block: 'center' });
        return;
      }
      if (widget !== null) window.turnstile.reset(widget);   // each check can only be used once
      // Field mistakes from the Worker go under their fields. Anything else shows the general message.
      if (!(result.fields && showErrors(result.fields))) failed.hidden = false;
    }).catch(function () {
      setSending(false);
      if (widget !== null) window.turnstile.reset(widget);
      failed.hidden = false;
    });
  });
})();
