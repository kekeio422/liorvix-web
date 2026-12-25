// Contextual in-app auth modal (Google/GitHub + email OTP) and pending-action resume.
import { isGuestSession } from './state.js';
import { $, $$, go, toast } from './ui.js';
import { t } from './i18n-mod.js';

const PENDING_KEY = 'liorvix.pending_action.v1';
const LAST_EMAIL_KEY = 'liorvix.auth.last-email.v1';
const PENDING_TTL_MS = 15 * 60 * 1000;

export const PROTECTED_VIEWS = new Set(['diag', 'resume', 'ats', 'mock', 'pts', 'me']);
export function viewAuthReason(v) {
  return t('auth.reason.' + v, null, t('auth.subDefault'));
}
export const VIEW_AUTH_REASONS = new Proxy({}, {
  get(_, prop) { return typeof prop === 'string' ? viewAuthReason(prop) : ''; },
});

let pendingEmail = '';
let resendTimer = 0;
let afterLoginHook = null;
let amCaptchaToken = null, amCaptchaState = 'idle', amCaptchaWaiters = [], altchaLoadPromise = null;

function ensureAltchaAssets() {
  if (typeof customElements !== 'undefined' && customElements.get('altcha-widget')) return Promise.resolve(true);
  if (altchaLoadPromise) return altchaLoadPromise;
  altchaLoadPromise = new Promise((resolve) => {
    if (!document.querySelector('link[data-altcha-css]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = '/assets/vendor/altcha.css?v=20261225-p1';
      link.setAttribute('data-altcha-css', '1'); document.head.appendChild(link);
    }
    const done = () => (typeof customElements !== 'undefined' && customElements.whenDefined
      ? customElements.whenDefined('altcha-widget').then(() => resolve(true), () => resolve(false)) : resolve(true));
    const cur = document.querySelector('script[data-altcha-js]');
    if (cur) { cur.addEventListener('load', done, { once: true }); return; }
    const s = document.createElement('script');
    s.src = '/assets/vendor/altcha.min.js?v=20261225-p1'; s.async = true; s.setAttribute('data-altcha-js', '1');
    s.onload = done; s.onerror = () => { altchaLoadPromise = null; resolve(false); };
    document.head.appendChild(s);
  });
  return altchaLoadPromise;
}

function notifyCaptchaWaiters(token) {
  const list = amCaptchaWaiters; amCaptchaWaiters = [];
  list.forEach((fn) => { try { fn(token); } catch (e) {} });
}

function resetModalCaptcha(autoVerify) {
  amCaptchaToken = null; amCaptchaState = autoVerify ? 'verifying' : 'idle';
  const widget = $('#amCaptcha');
  if (!widget) return;
  try {
    if (typeof widget.reset === 'function') widget.reset();
    if (autoVerify && typeof widget.verify === 'function') widget.verify();
  } catch (e) { amCaptchaState = 'idle'; }
}

function syncModalOAuth(providers) {
  if (!providers) return;
  let visibleCount = 0;
  $$('#authMask [data-am-oauth]').forEach((btn) => {
    const p = btn.getAttribute('data-am-oauth');
    const disabled = Boolean(p && providers[p] === false);
    btn.hidden = disabled; if (!disabled) visibleCount += 1;
  });
  const wrap = $('#authMask .am-oauth');
  if (wrap) { wrap.hidden = visibleCount === 0; wrap.style.gridTemplateColumns = visibleCount === 1 ? '1fr' : ''; }
  const sep = $('#authMask .am-or'); if (sep) sep.hidden = visibleCount === 0;
}

function prepareModalCaptcha() {
  const wrap = $('#amCaptchaWrap');
  const loadCfg = window.LXR && typeof window.LXR.loadAuthConfig === 'function'
    ? window.LXR.loadAuthConfig() : Promise.resolve(null);
  return loadCfg.then((cfg) => {
    if (cfg && cfg.providers) syncModalOAuth(cfg.providers);
    const enabled = Boolean(cfg && cfg.captchaEnabled);
    if (wrap) wrap.hidden = !enabled;
    if (!enabled) return false;
    return ensureAltchaAssets().then(() => {
      if (!amCaptchaToken && amCaptchaState !== 'verifying') resetModalCaptcha(false);
      return true;
    });
  }).catch(() => { if (wrap) wrap.hidden = true; return false; });
}

function waitForModalCaptcha(timeoutMs) {
  if (amCaptchaToken) return Promise.resolve(amCaptchaToken);
  const widget = $('#amCaptcha');
  if (amCaptchaState !== 'verifying' && widget && typeof widget.verify === 'function') {
    amCaptchaState = 'verifying';
    try { widget.verify(); } catch (e) { amCaptchaState = 'idle'; }
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (tok) => {
      if (settled) return;
      settled = true;
      clearTimeout(tm);
      resolve(tok || null);
    };
    const tm = setTimeout(() => done(null), timeoutMs || 8000);
    amCaptchaWaiters.push(done);
  });
}

function readPendingAction() {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (!item || !item.type || (item.savedAt && Date.now() - item.savedAt > PENDING_TTL_MS)) {
      sessionStorage.removeItem(PENDING_KEY);
      return null;
    }
    return item;
  } catch (e) {
    return null;
  }
}

export function savePendingAction(action) {
  if (!action || !action.type) return;
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...action, savedAt: Date.now() })); } catch (e) {}
}

export function clearPendingAction() { try { sessionStorage.removeItem(PENDING_KEY); } catch (e) {} }

export function resumePendingAction(handlers) {
  const action = readPendingAction();
  clearPendingAction();
  if (!action || !handlers) return false;
  if (action.type === 'save' && action.k && handlers.toggleSaved) { handlers.toggleSaved(action.k, action.id); toast(t('auth.toastSaved')); return true; }
  if (action.type === 'ats' && action.k && handlers.openAts) { handlers.openAts(action.k); return true; }
  if (action.type === 'mock' && action.k && handlers.openMock) { handlers.openMock(action.k); return true; }
  if (action.type === 'recommendations') { go('jobs'); if (handlers.openRecommendations) handlers.openRecommendations(); return true; }
  if (action.type === 'saved_tab') { if (handlers.openSavedTab) handlers.openSavedTab(); else go('jobs'); return true; }
  if (action.type === 'resume') { go('resume'); return true; }
  if (action.type === 'view' && action.view) { go(action.view); return true; }
  if (action.type === 'jobs_more') { if (handlers.unlockJobs) handlers.unlockJobs(); toast(t('auth.toastUnlocked')); return true; }
  return false;
}

function setMsg(text, isErr) {
  const el = $('#amMsg');
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('is-err', Boolean(isErr && text));
  el.hidden = !text;
}

function setStep(step) {
  const s1 = $('#amStepEmail');
  const s2 = $('#amStepCode');
  if (s1) s1.hidden = step !== 'email';
  if (s2) s2.hidden = step !== 'code';
  setMsg('', false);
  const focusTarget = step === 'code' ? $('#amCode') : $('#amEmail');
  if (focusTarget) setTimeout(() => { try { focusTarget.focus(); } catch (e) {} }, 40);
}

function startCooldown(secs) {
  const btn = $('#amResend');
  if (!btn) return;
  clearInterval(resendTimer);
  let left = Math.max(1, Number(secs) || 60);
  const paint = () => {
    if (left <= 0) {
      clearInterval(resendTimer);
      btn.disabled = false;
      btn.textContent = t('auth.resend');
      return;
    }
    btn.disabled = true;
    btn.textContent = t('auth.resendIn', { s: left });
  };
  paint();
  resendTimer = setInterval(() => { left -= 1; paint(); }, 1000);
}

export function openAuthModal(reasonText) {
  const mask = $('#authMask');
  if (!mask) {
    location.href = (window.LXR && window.LXR.loginUrl) ? window.LXR.loginUrl() : '/login';
    return;
  }
  const sub = $('#amSub');
  if (sub) sub.textContent = reasonText || t('auth.subDefault');
  const emailEl = $('#amEmail');
  if (emailEl && !emailEl.value) {
    try { emailEl.value = localStorage.getItem(LAST_EMAIL_KEY) || ''; } catch (e) {}
  }
  const codeEl = $('#amCode');
  if (codeEl) codeEl.value = '';
  const full = $('#amFullLogin');
  if (full) {
    full.href = (window.LXR && window.LXR.loginUrl)
      ? window.LXR.loginUrl()
      : '/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash);
  }
  setStep('email');
  mask.classList.add('on');
  mask.setAttribute('aria-hidden', 'false');
  prepareModalCaptcha();
}

export function closeAuthModal(keepPending) {
  const mask = $('#authMask');
  if (!mask) return;
  mask.classList.remove('on');
  mask.setAttribute('aria-hidden', 'true');
  clearInterval(resendTimer);
  if (!keepPending) clearPendingAction();
}

export function requireAuth(action, reasonText, onAuthed) {
  if (!isGuestSession()) {
    if (typeof onAuthed === 'function') onAuthed();
    return true;
  }
  savePendingAction(action);
  openAuthModal(reasonText);
  return false;
}

export function initAuthModal(onAuthenticated) {
  afterLoginHook = typeof onAuthenticated === 'function' ? onAuthenticated : null;
  const mask = $('#authMask');
  if (!mask) return;

  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target.closest('[data-amclose]')) {
      closeAuthModal(false);
    }
  });

  $$('#authMask [data-am-oauth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const provider = btn.getAttribute('data-am-oauth');
      if (!provider) return;
      if (window.LXR && typeof window.LXR.startOAuth === 'function') {
        btn.disabled = true;
        window.LXR.startOAuth(provider, location.pathname + location.search + location.hash).then((res) => {
          if (res && !res.ok) {
            btn.disabled = false;
            setMsg(res.error || t('auth.errOauth'), true);
          }
        });
      } else {
        location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash);
      }
    });
  });

  const full = $('#amFullLogin');
  if (full) {
    full.addEventListener('click', (e) => {
      e.preventDefault();
      closeAuthModal(true);
      location.href = (window.LXR && window.LXR.loginUrl)
        ? window.LXR.loginUrl()
        : '/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash);
    });
  }

  const widget = $('#amCaptcha');
  if (widget) {
    widget.addEventListener('statechange', (e) => {
      const d = (e && e.detail) || {};
      if (d.state === 'verifying') {
        amCaptchaState = 'verifying';
      } else if (d.state === 'verified' && d.payload) {
        amCaptchaState = 'verified';
        amCaptchaToken = d.payload;
        notifyCaptchaWaiters(amCaptchaToken);
      } else if (d.state === 'error' || d.state === 'expired' || d.state === 'unverified') {
        amCaptchaState = d.state;
        amCaptchaToken = null;
        if (d.state === 'error') notifyCaptchaWaiters(null);
      }
    });
  }

  const sendCode = () => {
    const emailInput = $('#amEmail');
    const mail = String(emailInput ? emailInput.value : '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) {
      setMsg(t('auth.errEmail'), true);
      if (emailInput) emailInput.focus();
      return;
    }
    const sendBtn = $('#amSendOtp');
    if (sendBtn) sendBtn.disabled = true;
    setMsg('', false);

    prepareModalCaptcha().then((captchaEnabled) => {
      if (!captchaEnabled) return null;
      if (amCaptchaToken) return amCaptchaToken;
      if (amCaptchaState === 'verifying') {
        setMsg(t('auth.verifyingCaptcha'), false);
        return waitForModalCaptcha(8000);
      }
      return null;
    }).then((captchaToken) => {
      const wrap = $('#amCaptchaWrap');
      const needsCaptcha = Boolean(wrap && !wrap.hidden);
      if (needsCaptcha && !captchaToken) {
        if (sendBtn) sendBtn.disabled = false;
        setMsg(t('auth.errCaptcha'), true);
        return null;
      }
      if (!window.LXR || typeof window.LXR.sendOtp !== 'function') {
        throw new Error(t('auth.errOtpNotReady'));
      }
      return window.LXR.sendOtp(mail, captchaToken || null);
    }).then((res) => {
      if (sendBtn) sendBtn.disabled = false;
      if (!res) return;
      if (!res.ok) {
        resetModalCaptcha(false);
        setMsg((res.data && res.data.error) || t('auth.errSendFail'), true);
        return;
      }
      amCaptchaToken = null;
      amCaptchaState = 'idle';
      pendingEmail = mail;
      try { localStorage.setItem(LAST_EMAIL_KEY, mail); } catch (e) {}
      const sentTo = $('#amSentTo');
      if (sentTo) sentTo.textContent = mail;
      setStep('code');
      startCooldown(30);
    }).catch(() => {
      if (sendBtn) sendBtn.disabled = false;
      resetModalCaptcha(false);
      setMsg(t('auth.errNetwork'), true);
    });
  };

  const sendForm = $('#amStepEmail');
  if (sendForm) {
    sendForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sendCode();
    });
  }

  const resendBtn = $('#amResend');
  if (resendBtn) {
    resendBtn.addEventListener('click', () => {
      if (!resendBtn.disabled) sendCode();
    });
  }

  const backBtn = $('#amBack');
  if (backBtn) {
    backBtn.addEventListener('click', () => setStep('email'));
  }

  const codeInput = $('#amCode');
  if (codeInput) {
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
    });
  }

  const verifyForm = $('#amStepCode');
  if (verifyForm) {
    verifyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const token = String(codeInput ? codeInput.value : '').trim();
      if (!/^\d{6}$/.test(token)) {
        setMsg(t('auth.errCode'), true);
        if (codeInput) codeInput.focus();
        return;
      }
      const verifyBtn = $('#amVerify');
      if (verifyBtn) verifyBtn.disabled = true;
      setMsg('', false);
      window.LXR.verifyOtp(pendingEmail, token).then((res) => {
        if (!res || !res.ok) {
          if (verifyBtn) verifyBtn.disabled = false;
          setMsg((res && res.data && res.data.error) || t('auth.errVerifyFail'), true);
          return null;
        }
        return window.LXR && typeof window.LXR.reloadUserData === 'function'
          ? window.LXR.reloadUserData()
          : null;
      }).then(() => {
        if (verifyBtn) verifyBtn.disabled = false;
        if (!window.LXR || typeof window.LXR.isSignedIn !== 'function' || !window.LXR.isSignedIn()) return;
        closeAuthModal(true);
        if (afterLoginHook) afterLoginHook();
      }).catch(() => {
        if (verifyBtn) verifyBtn.disabled = false;
        setMsg(t('auth.errSyncFail'), true);
      });
    });
  }
}
