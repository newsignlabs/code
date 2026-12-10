/* ==========================================================================
   Newsign Labs — "Start a project" form → Planner
   The compiled app's form only shows its "Signal received." view; this sends the
   brief to Planner first (POST JSON, no cookies) and lets the app show that view
   only once Planner has confirmed. Planner turns it into a draft job.
   - Endpoint: content key intake.endpoint (editable at /admin). Blank = the form
     behaves exactly as before, nothing is sent.
   - The Planner origin must also be in the CSP connect-src of index.html.
   - No innerHTML (Trusted Types): messages are set with textContent.
   - Contract: newsignlabs/planner specs/003-website-intake/contracts/public-briefs.md
   ========================================================================== */

import { t } from './content.js';

const EMAIL = '[data-testid="input-project-email"]';
const opened = new WeakMap();          // form -> time it appeared (bot check)
const pass = new WeakSet();            // forms whose next submit goes straight to the app

function endpoint() {
  const url = t('intake.endpoint', '').trim();
  return /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url) ? url : '';
}

function prepare(form) {
  if (opened.has(form)) return;
  opened.set(form, performance.now());
  // Honeypot: people never see or tab to it; form-filling bots do fill it.
  const trap = document.createElement('input');
  trap.type = 'text';
  trap.name = 'website';
  trap.tabIndex = -1;
  trap.autocomplete = 'off';
  trap.hidden = true;
  trap.setAttribute('aria-hidden', 'true');
  trap.className = 'nl-intake-trap';
  form.appendChild(trap);
}

function status(form) {
  let el = form.querySelector('.nl-intake-msg');
  if (!el) {
    el = document.createElement('p');
    el.className = 'nl-intake-msg';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const button = form.querySelector('[data-testid="button-submit-project"]');
    (button || form.lastElementChild || form).insertAdjacentElement(button ? 'afterend' : 'beforeend', el);
  }
  return el;
}

function say(form, text, isError) {
  const el = status(form);
  el.textContent = text;
  el.classList.toggle('is-error', !!isError);
  el.hidden = !text;
}

async function send(form) {
  const field = (sel) => (form.querySelector(sel) || {}).value || '';
  const body = {
    name: field('[data-testid="input-project-name"]').trim(),
    service: field('[data-testid="select-project-service"]').trim(),
    email: field(EMAIL).trim(),
    website: field('.nl-intake-trap'),
    elapsed_ms: Math.round(performance.now() - (opened.get(form) || performance.now())),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(endpoint(), {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return res.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.querySelector(EMAIL) || !endpoint()) return;
  if (pass.has(form)) { pass.delete(form); return; }      // confirmed: let the app show its success view
  event.preventDefault();
  event.stopImmediatePropagation();
  const button = form.querySelector('[data-testid="button-submit-project"]');
  if (form.getAttribute('aria-busy') === 'true') return;
  form.setAttribute('aria-busy', 'true');
  if (button) button.disabled = true;
  say(form, t('form.sending', 'Sending your brief…'));
  const code = await send(form);
  form.removeAttribute('aria-busy');
  if (button) button.disabled = false;
  if (code === 201) {
    say(form, '');
    pass.add(form);
    form.requestSubmit(button || undefined);
  } else if (code === 429) {
    say(form, t('form.errorLimit', 'You have sent a few briefs already. Please try again later, or reach us on WhatsApp.'), true);
  } else if (code === 422) {
    say(form, t('form.errorInvalid', 'Please check your name, email and project type, then send again.'), true);
  } else {
    say(form, t('form.error', "We couldn't send your brief just now. Please try again in a moment, or reach us on WhatsApp."), true);
  }
}

export function initProjectIntake() {
  window.addEventListener('submit', onSubmit, true);    // capture: runs before the app's own handler
  const scan = () => document.querySelectorAll(EMAIL).forEach((input) => input.form && prepare(input.form));
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
}

initProjectIntake();
