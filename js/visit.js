/*
 * Liorvix lightweight first-party visit, session & active-duration beacon (A3-1).
 * Tracks both guest and authenticated foreground sessions, dual-timezone slots,
 * first-touch attribution snapshot, and never blocks rendering or interaction.
 */
(function () {
  'use strict';

  var VID_KEY = 'lrx_vid_v1', SID_KEY = 'lrx_sid_v1', DEDUP_KEY = 'lrx_vt_v2';
  var UTM_KEY = 'lrx_utm_v1', FT_KEY = 'lrx_ft_v1', SESSION_KEY = 'liorvix.auth.session.v1';
  var SESSION_GAP_MS = 30 * 60 * 1000, DEDUP_MS = 2 * 60 * 1000, TOKEN_EXPIRY_SKEW_MS = 15 * 1000;
  var AUTH_WAIT_MS = 2500, IDLE_THRESHOLD_MS = 90 * 1000, TICK_MS = 5 * 1000;
  var FIRST_HEARTBEAT_SEC = 8, HEARTBEAT_FLUSH_MS = 30 * 1000, MAX_TICK_STEP_SEC = 10;

  var lastInteractionAt = Date.now(), lastInteractionMark = 0;
  var lastTickAt = Date.now(), lastFlushAt = Date.now();
  var pendingActiveSec = 0, activePath = '', lastAuthedPathSent = '';
  var initialSent = false, hasSentHeartbeat = false;
  var isPageVisible = document.visibilityState !== 'hidden';
  var authWaitTimer = 0, hashTimer = 0;

  function isAutomatedBrowser() {
    try { return Boolean(navigator && navigator.webdriver); } catch (_e) { return false; }
  }

  function randomId(prefix) {
    var p = prefix || 'v_';
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(12);
        window.crypto.getRandomValues(bytes);
        var out = '';
        for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
        return p + out;
      }
    } catch (_e) {}
    return p + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function getVisitorId() {
    try {
      var existing = window.localStorage.getItem(VID_KEY);
      if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
      var created = randomId('v_');
      window.localStorage.setItem(VID_KEY, created);
      return created;
    } catch (_e) {
      return randomId('v_');
    }
  }

  function getSessionId() {
    var now = Date.now();
    try {
      var raw = window.localStorage.getItem(SID_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (
          parsed &&
          typeof parsed.id === 'string' &&
          /^[A-Za-z0-9_-]{8,64}$/.test(parsed.id) &&
          Number(parsed.lastAt) > 0 &&
          now - Number(parsed.lastAt) < SESSION_GAP_MS
        ) {
          parsed.lastAt = now;
          window.localStorage.setItem(SID_KEY, JSON.stringify(parsed));
          return parsed.id;
        }
      }
      var nextId = randomId('s_');
      window.localStorage.setItem(SID_KEY, JSON.stringify({ id: nextId, lastAt: now }));
      return nextId;
    } catch (_e) {
      return randomId('s_');
    }
  }

  function readUtm() {
    var result = { utmSource: '', utmMedium: '', utmCampaign: '', utmContent: '', utmTerm: '' };
    var keys = [
      ['utm_source', 'utmSource'], ['utm_medium', 'utmMedium'], ['utm_campaign', 'utmCampaign'],
      ['utm_content', 'utmContent'], ['utm_term', 'utmTerm'],
    ];
    try {
      var params = new URLSearchParams(window.location.search || '');
      var found = false;
      for (var i = 0; i < keys.length; i++) {
        var val = (params.get(keys[i][0]) || '').trim().slice(0, 64);
        if (val) { result[keys[i][1]] = val; found = true; }
      }
      if (found) { window.sessionStorage.setItem(UTM_KEY, JSON.stringify(result)); return result; }
      var parsed = JSON.parse(window.sessionStorage.getItem(UTM_KEY) || 'null');
      if (parsed && typeof parsed === 'object') {
        for (var j = 0; j < keys.length; j++) result[keys[j][1]] = String(parsed[keys[j][1]] || '').slice(0, 64);
      }
    } catch (_e) {}
    return result;
  }

  function ensureFirstTouch(path, utm) {
    try {
      var parsed = JSON.parse(window.localStorage.getItem(FT_KEY) || 'null');
      if (parsed && typeof parsed === 'object' && parsed.ts) return parsed;
      var snap = {
        ts: Date.now(), landingPath: path, referrer: (document.referrer || '').slice(0, 300),
        utmSource: utm.utmSource || '', utmMedium: utm.utmMedium || '', utmCampaign: utm.utmCampaign || '',
        utmContent: utm.utmContent || '', utmTerm: utm.utmTerm || '',
      };
      window.localStorage.setItem(FT_KEY, JSON.stringify(snap));
      return snap;
    } catch (_e) { return null; }
  }

  function readEnvContext() {
    var tz = '', tzOffsetMin = 0, uiLang = '', browserLang = '';
    try { tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').slice(0, 64); } catch (_e) {}
    try { tzOffsetMin = -new Date().getTimezoneOffset(); } catch (_e) {}
    try { uiLang = window.localStorage.getItem('lrx_lang') || document.documentElement.lang || ''; } catch (_e) { uiLang = document.documentElement.lang || ''; }
    try { browserLang = String(navigator.language || '').slice(0, 32); } catch (_e) {}
    var vw = window.innerWidth || (window.screen && window.screen.width) || 0;
    var vh = window.innerHeight || (window.screen && window.screen.height) || 0;
    return {
      clientTz: tz || undefined,
      tzOffsetMin: Number.isFinite(tzOffsetMin) ? tzOffsetMin : undefined,
      uiLang: uiLang || undefined,
      browserLang: browserLang || undefined,
      uiTheme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
      screenWidth: vw || undefined, viewportWidth: vw || undefined, viewportHeight: vh || undefined,
    };
  }

  function readSessionInfo() {
    try {
      var raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return { token: '', hasRefreshable: false };
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return { token: '', hasRefreshable: false };
      var hasRefresh = typeof parsed.refresh_token === 'string' && parsed.refresh_token.length >= 10;
      if (typeof parsed.access_token !== 'string' || parsed.access_token.length < 20) {
        return { token: '', hasRefreshable: hasRefresh };
      }
      if (parsed.expires_at && Number(parsed.expires_at) * 1000 < Date.now() + TOKEN_EXPIRY_SKEW_MS) {
        return { token: '', hasRefreshable: hasRefresh };
      }
      return { token: parsed.access_token, hasRefreshable: hasRefresh };
    } catch (_e) {
      return { token: '', hasRefreshable: false };
    }
  }

  function currentPath() {
    var p = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    if (p === '/index.html') p = '/app';
    if (p === '/home.html') p = '/';
    if (p === '/about.html') p = '/about';
    if (p === '/login.html') p = '/login';
    if (p === '/app' && window.location.hash) {
      var view = window.location.hash.replace(/^#/, '').split('?')[0].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
      if (view) return '/app#' + view;
    }
    return p;
  }

  function isAdminPath(path) {
    return path === '/admin' || path.indexOf('/admin/') === 0;
  }

  function shouldSkip(path, authed, force) {
    if (isAdminPath(path)) return true;
    var key = (authed ? 'a:' : 'g:') + path;
    try {
      var raw = window.sessionStorage.getItem(DEDUP_KEY);
      var map = raw ? JSON.parse(raw) : {};
      var now = Date.now();
      var prev = Number(map && map[key] ? map[key] : 0);
      if (!force && prev && now - prev < DEDUP_MS) return true;
      map[key] = now;
      var keys = Object.keys(map);
      if (keys.length > 32) {
        keys.sort(function (a, b) { return Number(map[a] || 0) - Number(map[b] || 0); });
        for (var i = 0; i < keys.length - 20; i++) delete map[keys[i]];
      }
      window.sessionStorage.setItem(DEDUP_KEY, JSON.stringify(map));
    } catch (_e) {}
    return false;
  }

  function apiBase() {
    return (window.WORKSPACE_CONFIG && window.WORKSPACE_CONFIG.apiBase)
      ? String(window.WORKSPACE_CONFIG.apiBase).replace(/\/+$/, '')
      : '';
  }

  function postPayload(url, payload, token) {
    if (token && typeof window.fetch === 'function') {
      window.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: payload,
        keepalive: true,
        credentials: 'omit',
      }).catch(function () {});
      return;
    }
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=UTF-8' }))) {
      return;
    }
    if (typeof window.fetch === 'function') {
      window.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: payload,
        keepalive: true,
        credentials: 'omit',
      }).catch(function () {});
    }
  }

  function buildBaseBody(eventType, activeSeconds, path) {
    var env = readEnvContext();
    return {
      eventType: eventType,
      activeSeconds: activeSeconds || undefined,
      path: path,
      visitorId: getVisitorId(),
      sessionId: getSessionId(),
      clientTz: env.clientTz,
      tzOffsetMin: env.tzOffsetMin,
      uiLang: env.uiLang,
      uiTheme: env.uiTheme,
      screenWidth: env.screenWidth,
      viewportWidth: env.viewportWidth,
      viewportHeight: env.viewportHeight,
    };
  }

  function sendVisit(force) {
    try {
      if (isAutomatedBrowser()) return;
      var path = currentPath();
      activePath = path;
      var token = readSessionInfo().token;
      if (shouldSkip(path, Boolean(token), force)) return;

      initialSent = true;
      if (token) lastAuthedPathSent = path;

      var carrySeconds = 0;
      if (pendingActiveSec >= 2) {
        carrySeconds = Math.min(300, Math.round(pendingActiveSec));
        pendingActiveSec = 0;
        lastFlushAt = Date.now();
        hasSentHeartbeat = true;
      }

      var utm = readUtm();
      ensureFirstTouch(path, utm);
      var env = readEnvContext();
      var body = Object.assign(buildBaseBody('pageview', carrySeconds, path), {
        referrer: document.referrer || '',
        utmSource: utm.utmSource || undefined,
        utmMedium: utm.utmMedium || undefined,
        utmCampaign: utm.utmCampaign || undefined,
        utmContent: utm.utmContent || undefined,
        utmTerm: utm.utmTerm || undefined,
        browserLang: env.browserLang,
      });
      postPayload(apiBase() + '/api/site/visit', JSON.stringify(body), token);
    } catch (_e) {}
  }

  function accumulateActive(allowHiddenFinal) {
    var now = Date.now();
    var elapsedSec = (now - lastTickAt) / 1000;
    lastTickAt = now;
    var visibleNow = document.visibilityState === 'visible';
    if (elapsedSec <= 0 || (!visibleNow && !(allowHiddenFinal && isPageVisible))) {
      isPageVisible = visibleNow;
      return;
    }
    isPageVisible = visibleNow;
    if (now - lastInteractionAt > IDLE_THRESHOLD_MS || isAdminPath(activePath || currentPath())) return;
    pendingActiveSec += Math.min(MAX_TICK_STEP_SEC, elapsedSec);
  }

  function flushHeartbeat(minSeconds, allowHiddenFinal) {
    try {
      if (isAutomatedBrowser()) { pendingActiveSec = 0; return; }
      accumulateActive(Boolean(allowHiddenFinal));
      if (pendingActiveSec < (typeof minSeconds === 'number' ? minSeconds : 5)) return;
      var path = activePath || currentPath();
      if (isAdminPath(path)) { pendingActiveSec = 0; return; }
      var secondsToSend = Math.min(300, Math.round(pendingActiveSec));
      pendingActiveSec = 0;
      lastFlushAt = Date.now();
      hasSentHeartbeat = true;
      postPayload(
        apiBase() + '/api/site/visit',
        JSON.stringify(buildBaseBody('heartbeat', secondsToSend, path)),
        readSessionInfo().token
      );
    } catch (_e) {}
  }

  function markInteraction() {
    var now = Date.now();
    if (now - lastInteractionMark < 3000) return;
    lastInteractionMark = now;
    lastInteractionAt = now;
  }

  function touchActivity() {
    lastInteractionAt = Date.now();
    accumulateActive(false);
    if (!hasSentHeartbeat && pendingActiveSec >= 2) flushHeartbeat(2, false);
  }

  function scheduleInitial() {
    if (isAutomatedBrowser()) return;
    activePath = currentPath();
    var session = readSessionInfo();
    if (!session.token && session.hasRefreshable) {
      authWaitTimer = window.setTimeout(function () {
        authWaitTimer = 0;
        if (!initialSent) sendVisit(false);
      }, AUTH_WAIT_MS);
      return;
    }
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(function () { sendVisit(false); }, { timeout: 1500 });
    } else {
      window.setTimeout(function () { sendVisit(false); }, 400);
    }
  }

  function handleAuthTransition() {
    if (authWaitTimer) { window.clearTimeout(authWaitTimer); authWaitTimer = 0; }
    if (!readSessionInfo().token) return;
    var path = currentPath();
    if (lastAuthedPathSent !== path) {
      accumulateActive(false);
      lastInteractionAt = Date.now();
      sendVisit(true);
    }
  }

  window.__LRX_VISIT__ = {
    getVisitorId: getVisitorId,
    getSessionId: getSessionId,
    getAuthToken: function () { return readSessionInfo().token; },
    getCurrentPath: currentPath,
    getFirstTouch: function () { return ensureFirstTouch(currentPath(), readUtm()); },
    getEnvContext: readEnvContext,
    getApiBase: apiBase,
    postPayload: postPayload,
    isAutomated: isAutomatedBrowser,
    touchActivity: touchActivity,
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') scheduleInitial();
  else document.addEventListener('DOMContentLoaded', scheduleInitial, { once: true });

  window.addEventListener('lxr:auth', function (ev) {
    if (ev && ev.detail && ev.detail.signedIn) handleAuthTransition();
  });
  window.addEventListener('storage', function (ev) {
    if (ev && ev.key === SESSION_KEY && ev.newValue) handleAuthTransition();
  });
  window.addEventListener('hashchange', function () {
    var nextPath = currentPath();
    if (nextPath.indexOf('/app') !== 0) return;
    accumulateActive(false);
    if (pendingActiveSec >= 3 && activePath && activePath !== nextPath) flushHeartbeat(3, false);
    activePath = nextPath;
    window.clearTimeout(hashTimer);
    hashTimer = window.setTimeout(function () { sendVisit(false); }, 450);
  });

  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'click', 'mousemove'].forEach(function (evt) {
    window.addEventListener(evt, markInteraction, { passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushHeartbeat(2, true);
    else { isPageVisible = true; lastTickAt = Date.now(); lastInteractionAt = Date.now(); }
  });
  window.addEventListener('pagehide', function () { flushHeartbeat(2, true); });
  window.setInterval(function () {
    accumulateActive(false);
    if (!hasSentHeartbeat && pendingActiveSec >= FIRST_HEARTBEAT_SEC) {
      flushHeartbeat(FIRST_HEARTBEAT_SEC, false);
      return;
    }
    if (pendingActiveSec >= 30 || (pendingActiveSec >= 10 && Date.now() - lastFlushAt >= HEARTBEAT_FLUSH_MS)) {
      flushHeartbeat(10, false);
    }
  }, TICK_MS);
})();
