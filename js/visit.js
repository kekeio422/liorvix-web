/*
 * Liorvix lightweight first-party visit & authenticated active-duration beacon.
 * Runs asynchronously during idle time, pauses automatically when hidden or
 * idle, never blocks rendering or interaction, and silently ignores errors.
 */
(function () {
  'use strict';

  var VID_KEY = 'lrx_vid_v1';
  var DEDUP_KEY = 'lrx_vt_v2';
  var UTM_KEY = 'lrx_utm_v1';
  var SESSION_KEY = 'liorvix.auth.session.v1';
  var DEDUP_MS = 2 * 60 * 1000;
  var TOKEN_EXPIRY_SKEW_MS = 15 * 1000;
  var AUTH_WAIT_MS = 2500;
  var IDLE_THRESHOLD_MS = 90 * 1000;
  var TICK_MS = 5 * 1000;
  var HEARTBEAT_FLUSH_MS = 60 * 1000;
  var MAX_TICK_STEP_SEC = 10;

  var lastInteractionAt = Date.now();
  var lastInteractionMark = 0;
  var lastTickAt = Date.now();
  var lastFlushAt = Date.now();
  var pendingActiveSec = 0;
  var activePath = '';
  var lastAuthedPathSent = '';
  var initialSent = false;
  var authWaitTimer = 0;
  var hashTimer = 0;

  function randomId() {
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(12);
        window.crypto.getRandomValues(bytes);
        var out = '';
        for (var i = 0; i < bytes.length; i++) {
          out += bytes[i].toString(16).padStart(2, '0');
        }
        return 'v_' + out;
      }
    } catch (_e) {}
    return 'v_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function getVisitorId() {
    try {
      var existing = window.localStorage.getItem(VID_KEY);
      if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
      var created = randomId();
      window.localStorage.setItem(VID_KEY, created);
      return created;
    } catch (_e) {
      return randomId();
    }
  }

  function readUtm() {
    var result = { utmSource: '', utmMedium: '', utmCampaign: '' };
    try {
      var params = new URLSearchParams(window.location.search || '');
      var s = (params.get('utm_source') || '').trim().slice(0, 64);
      var m = (params.get('utm_medium') || '').trim().slice(0, 64);
      var c = (params.get('utm_campaign') || '').trim().slice(0, 64);
      if (s || m || c) {
        result = { utmSource: s, utmMedium: m, utmCampaign: c };
        window.sessionStorage.setItem(UTM_KEY, JSON.stringify(result));
        return result;
      }
      var cached = window.sessionStorage.getItem(UTM_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object') {
          result.utmSource = String(parsed.utmSource || '').slice(0, 64);
          result.utmMedium = String(parsed.utmMedium || '').slice(0, 64);
          result.utmCampaign = String(parsed.utmCampaign || '').slice(0, 64);
        }
      }
    } catch (_e) {}
    return result;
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

  function endpointUrl() {
    var base = (window.WORKSPACE_CONFIG && window.WORKSPACE_CONFIG.apiBase)
      ? String(window.WORKSPACE_CONFIG.apiBase).replace(/\/+$/, '')
      : '';
    return base + '/api/site/visit';
  }

  function postPayload(payload, token) {
    var url = endpointUrl();
    if (token && typeof window.fetch === 'function') {
      window.fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: payload,
        keepalive: true,
        credentials: 'omit',
      }).catch(function () {});
      return;
    }

    if (navigator.sendBeacon) {
      var sent = navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=UTF-8' }));
      if (sent) return;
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

  function sendVisit(force) {
    try {
      var path = currentPath();
      activePath = path;
      var session = readSessionInfo();
      var token = session.token;
      var authed = Boolean(token);
      if (shouldSkip(path, authed, force)) return;

      initialSent = true;
      if (authed) lastAuthedPathSent = path;

      var carrySeconds = 0;
      if (authed && pendingActiveSec >= 3) {
        carrySeconds = Math.min(300, Math.round(pendingActiveSec));
        pendingActiveSec = 0;
        lastFlushAt = Date.now();
      }

      var utm = readUtm();
      var payload = JSON.stringify({
        eventType: 'pageview',
        activeSeconds: carrySeconds || undefined,
        path: path,
        referrer: document.referrer || '',
        visitorId: getVisitorId(),
        utmSource: utm.utmSource || undefined,
        utmMedium: utm.utmMedium || undefined,
        utmCampaign: utm.utmCampaign || undefined,
        screenWidth: window.innerWidth || (window.screen && window.screen.width) || undefined,
      });

      postPayload(payload, token);
    } catch (_e) {}
  }

  function accumulateActive() {
    var now = Date.now();
    var elapsedSec = (now - lastTickAt) / 1000;
    lastTickAt = now;
    if (elapsedSec <= 0) return;
    if (document.visibilityState !== 'visible') return;
    if (now - lastInteractionAt > IDLE_THRESHOLD_MS) return;
    if (!readSessionInfo().token) return;
    if (isAdminPath(activePath || currentPath())) return;
    pendingActiveSec += Math.min(MAX_TICK_STEP_SEC, elapsedSec);
  }

  function flushHeartbeat(minSeconds) {
    try {
      accumulateActive();
      var threshold = typeof minSeconds === 'number' ? minSeconds : 5;
      if (pendingActiveSec < threshold) return;
      var session = readSessionInfo();
      if (!session.token) {
        pendingActiveSec = 0;
        return;
      }
      var path = activePath || currentPath();
      if (isAdminPath(path)) {
        pendingActiveSec = 0;
        return;
      }
      var secondsToSend = Math.min(300, Math.round(pendingActiveSec));
      pendingActiveSec = 0;
      lastFlushAt = Date.now();
      var payload = JSON.stringify({
        eventType: 'heartbeat',
        activeSeconds: secondsToSend,
        path: path,
        visitorId: getVisitorId(),
        screenWidth: window.innerWidth || (window.screen && window.screen.width) || undefined,
      });
      postPayload(payload, session.token);
    } catch (_e) {}
  }

  function markInteraction() {
    var now = Date.now();
    if (now - lastInteractionMark < 3000) return;
    lastInteractionMark = now;
    lastInteractionAt = now;
  }

  function scheduleInitial() {
    activePath = currentPath();
    var session = readSessionInfo();
    // If an expired session with a refresh_token is stored, briefly wait for
    // bridge.js to finish refreshSession() so the initial pageview is attributed
    // to the authenticated student instead of an anonymous guest.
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
    if (authWaitTimer) {
      window.clearTimeout(authWaitTimer);
      authWaitTimer = 0;
    }
    var session = readSessionInfo();
    if (!session.token) return;
    var path = currentPath();
    if (lastAuthedPathSent !== path) {
      lastInteractionAt = Date.now();
      lastTickAt = Date.now();
      sendVisit(true);
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    scheduleInitial();
  } else {
    document.addEventListener('DOMContentLoaded', scheduleInitial, { once: true });
  }

  window.addEventListener('lxr:auth', function (ev) {
    var detail = (ev && ev.detail) || {};
    if (detail.signedIn) handleAuthTransition();
  });

  window.addEventListener('storage', function (ev) {
    if (ev && ev.key === SESSION_KEY && ev.newValue) {
      handleAuthTransition();
    }
  });

  window.addEventListener('hashchange', function () {
    var nextPath = currentPath();
    if (nextPath.indexOf('/app') !== 0) return;
    accumulateActive();
    if (pendingActiveSec >= 5 && activePath && activePath !== nextPath) {
      flushHeartbeat(5);
    }
    activePath = nextPath;
    window.clearTimeout(hashTimer);
    hashTimer = window.setTimeout(function () { sendVisit(false); }, 450);
  });

  var passiveOpts = { passive: true };
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'click', 'mousemove'].forEach(function (evt) {
    window.addEventListener(evt, markInteraction, passiveOpts);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      flushHeartbeat(3);
    } else {
      lastTickAt = Date.now();
      lastInteractionAt = Date.now();
    }
  });

  window.addEventListener('pagehide', function () {
    flushHeartbeat(3);
  });

  window.setInterval(function () {
    accumulateActive();
    var now = Date.now();
    if (pendingActiveSec >= 60 || (pendingActiveSec >= 10 && now - lastFlushAt >= HEARTBEAT_FLUSH_MS)) {
      flushHeartbeat(10);
    }
  }, TICK_MS);
})();
