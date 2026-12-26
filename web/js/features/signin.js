import { h } from '../core/dom.js';
import { changePassword, landingFor, loginWithPassword, requestCode, verifyCode } from '../core/auth.js';
import { store } from '../core/state.js';
import { kvGet, kvSet } from '../core/db.js';
import { band } from '../ui/band.js';
import { passwordField } from '../ui/fields.js';
import { toast } from '../ui/toast.js';

// Flip to true to make a password compulsory when creating an account.
const PASSWORD_REQUIRED_AT_SIGNUP = false;

const MESSAGES = {
  invalid_email: 'That email does not look right.',
  invalid_credentials: 'Email or password is not right.',
  too_many_attempts: 'Too many wrong tries. Wait a few minutes, or use Forgot password.',
  cooldown: (d) => `Please wait ${d.error.retryAfter || 30} seconds before asking again.`,
  rate_limited: 'Too many tries. Please wait a while and try again.',
  mail_failed: "We couldn't send the email. Please try again in a moment.",
  invalid_code: (d) => (d.error.attemptsLeft === 0
    ? 'That code is not right, and it has been cancelled. Ask for a new one.'
    : 'That code is not right. Check it and try again.'),
  expired: 'That code has expired. Ask for a new one.',
};

function explain(res) {
  if (res.status === 0) return "You're offline. Connect to the internet to sign in.";
  const code = res.data && res.data.error && res.data.error.code;
  if (code === 'weak_password') return res.data.error.message;
  const message = MESSAGES[code];
  if (message) return typeof message === 'function' ? message(res.data) : message;
  if (!res.data) return "Sign-in isn't available on this preview yet.";
  return 'Something went wrong. Please try again.';
}

const HEADINGS = {
  signup: ['Create your account', "We'll email you a 6-digit code to confirm your address."],
  code: ['Sign in with a code', "We'll email you a 6-digit code. New here? This creates your account."],
  reset: ['Reset your password', "We'll email you a 6-digit code. Then you can choose a new password."],
};

// Only same-site paths, so a crafted link cannot send someone elsewhere after signing in.
const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/');

// Sign in with email and password. Creating an account and resetting a password both go through
// an emailed 6-digit code, which also proves the address. A password is optional unless the flag above says otherwise.
export default async function signin({ query, navigate, door = 'student' }) {
  const next = safeNext(query.get('next'));
  let email = '';
  try {
    email = (await kvGet('lastEmail')) || '';
  } catch {
    /* no remembered email */
  }
  let timer = null;
  let focusEl = null;
  const root = h('section', { class: 'sheet auth' });

  const remember = async () => {
    try {
      await kvSet('lastEmail', email);
    } catch {
      /* fine */
    }
  };
  const finish = (message) => {
    clearInterval(timer);
    toast(message);
    navigate(query.get('next') ? next : landingFor(store.get().user), { replace: true });
  };
  const emailInput = (enterkeyhint) => h('input', {
    id: 'email', type: 'email', name: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none',
    spellcheck: 'false', required: true, enterkeyhint, placeholder: 'you@example.com', value: email,
  });

  function stepLogin(message = '') {
    clearInterval(timer);
    const emailEl = emailInput('next');
    const pw = passwordField({ id: 'password', label: 'Password', autocomplete: 'current-password' });
    const err = h('p', { class: 'err', role: 'alert' }, message);
    const button = h('button', { class: 'btn', type: 'submit' }, 'Sign in');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        email = emailEl.value.trim();
        button.disabled = true;
        button.textContent = 'Signing in…';
        err.textContent = '';
        const res = await loginWithPassword(email, pw.input.value);
        if (res.ok) {
          await remember();
          finish('Welcome back.');
          return;
        }
        err.textContent = explain(res);
        button.disabled = false;
        button.textContent = 'Sign in';
        pw.input.value = '';
        pw.input.focus();
      },
    }, h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), emailEl), pw.el, button, err,
      h('button', { class: 'btn ghost', type: 'button', onclick: () => codeNow() }, 'Email me a code instead'));
    // With a usable address already typed, the code is sent at once.
    const codeNow = () => {
      email = emailEl.value.trim();
      const ready = Boolean(email) && emailEl.validity.valid;
      stepEmail('code');
      if (ready) root.querySelector('form').requestSubmit();
    };
    const go = (mode) => () => { email = emailEl.value.trim(); stepEmail(mode); };
    root.replaceChildren(
      h('h1', null, door === 'recruiter' ? 'Recruiter sign in' : 'Sign in'),
      ...(door === 'recruiter' ? [h('p', { class: 'muted' }, 'Use your work email. Checking a badge or passport needs no account.')] : []),
      form,
      h('div', { class: 'links' },
        h('button', { class: 'link', type: 'button', onclick: go('reset') }, 'Forgot password?'),
        h('button', { class: 'link', type: 'button', onclick: go('signup') }, 'Create an account'),
        h('a', { class: 'link', href: '/help' }, 'Need help?')),
      h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: next }, 'Not now')));
    focusEl = email ? pw.input : emailEl; // a remembered email skips straight to the password
    focusEl.focus();
  }

  function stepEmail(mode, message = '') {
    clearInterval(timer);
    const emailEl = emailInput('send');
    const err = h('p', { class: 'err', role: 'alert' }, message);
    const button = h('button', { class: 'btn', type: 'submit' }, 'Send code');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        email = emailEl.value.trim();
        button.disabled = true;
        button.textContent = 'Sending…';
        err.textContent = '';
        const res = await requestCode(email, door);
        const sentJustNow = res.data && res.data.error && res.data.error.code === 'cooldown';
        if (res.ok || sentJustNow) {
          await remember();
          stepCode(mode, sentJustNow ? 'A code was just sent. Enter it below.' : '');
          return;
        }
        err.textContent = explain(res);
        button.disabled = false;
        button.textContent = 'Send code';
      },
    }, h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), emailEl), button, err);
    root.replaceChildren(
      h('h1', null, HEADINGS[mode][0]),
      h('p', { class: 'muted' }, HEADINGS[mode][1]),
      form,
      h('div', { class: 'links' }, h('button', { class: 'link', type: 'button', onclick: () => stepLogin() }, 'Back to sign in')));
    focusEl = emailEl;
    emailEl.focus();
  }

  function stepCode(mode, note = '') {
    let left = 30;
    const input = h('input', {
      id: 'code', class: 'code', name: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code',
      pattern: '[0-9]*', maxlength: '6', 'aria-label': '6-digit code', placeholder: '······',
    });
    const err = h('p', { class: 'err', role: 'alert' }, note);
    const resend = h('button', { class: 'link', type: 'button', disabled: true }, `Resend code in ${left}s`);
    let busy = false;

    const tick = () => {
      clearInterval(timer);
      left = 30;
      resend.disabled = true;
      resend.textContent = `Resend code in ${left}s`;
      timer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer);
          resend.disabled = false;
          resend.textContent = 'Resend code';
        } else {
          resend.textContent = `Resend code in ${left}s`;
        }
      }, 1000);
    };

    async function submit() {
      if (busy || !/^\d{6}$/.test(input.value)) return;
      busy = true;
      err.textContent = '';
      input.disabled = true;
      const res = await verifyCode(email, input.value);
      if (res.ok) {
        clearInterval(timer);
        afterCode(res.data, mode);
        return;
      }
      err.textContent = explain(res);
      busy = false;
      input.disabled = false;
      input.value = '';
      input.focus();
    }

    // Typing or pasting the sixth digit submits by itself.
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 6);
      if (input.value.length === 6) submit();
    });
    resend.addEventListener('click', async () => {
      resend.disabled = true;
      const res = await requestCode(email, door);
      err.textContent = res.ok ? 'A new code is on its way.' : explain(res);
      tick();
    });

    root.replaceChildren(
      h('h1', null, 'Check your email'),
      h('p', { class: 'muted' }, `We sent a 6-digit code to ${email}. It can take a minute.`),
      h('form', { onsubmit: (e) => { e.preventDefault(); submit(); } }, input, err),
      h('div', { class: 'links' },
        resend,
        h('button', { class: 'link', type: 'button', onclick: () => stepEmail(mode) }, 'Use a different email')));
    tick();
    focusEl = input;
    input.focus();
  }

  // After a code works the person is signed in. Offer a password once (or always, when resetting).
  async function afterCode(data, mode) {
    let dismissed = false;
    try {
      dismissed = Boolean(await kvGet('passwordPromptDismissed'));
    } catch {
      /* ask */
    }
    const welcome = data.isNew ? 'Welcome to Skillink.' : 'Welcome back.';
    const ask = mode === 'reset' || (!data.user.hasPassword && (PASSWORD_REQUIRED_AT_SIGNUP || !dismissed));
    if (ask) stepPassword(mode === 'reset', welcome);
    else finish(welcome);
  }

  function stepPassword(reset, welcome) {
    const pw = passwordField({
      id: 'new', label: reset ? 'New password' : 'Password', autocomplete: 'new-password',
      hint: 'At least 15 characters. A few ordinary words work well.',
    });
    const err = h('p', { class: 'err', role: 'alert' });
    const button = h('button', { class: 'btn', type: 'submit' }, 'Save password');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        err.textContent = '';
        const res = await changePassword(pw.input.value);
        if (res.ok) {
          finish('Password saved.');
          return;
        }
        err.textContent = explain(res);
        button.disabled = false;
        pw.input.focus();
      },
    }, pw.el, button, err);
    const skip = h('button', {
      class: 'btn ghost', type: 'button',
      onclick: async () => {
        if (!reset) {
          try {
            await kvSet('passwordPromptDismissed', true);
          } catch {
            /* ask again next time */
          }
        }
        finish(welcome);
      },
    }, reset ? 'Keep my old password' : 'Skip for now');
    root.replaceChildren(
      h('h1', null, reset ? 'Choose a new password' : 'Add a password?'),
      h('p', { class: 'muted' }, reset
        ? 'You are signed in. Pick a new password for next time.'
        : 'Optional. With a password you can sign in faster, and an emailed code always still works.'),
      form,
      ...(PASSWORD_REQUIRED_AT_SIGNUP && !reset ? [] : [h('div', { class: 'actions' }, skip)]));
    focusEl = pw.input;
    pw.input.focus();
  }

  stepLogin();
  return {
    el: h('div', null, band({ slim: true }), root),
    title: 'Sign in',
    chrome: false,
    focus: () => focusEl, // the keyboard opens straight on the right field
    destroy: () => clearInterval(timer),
  };
}
