/*
 * Liorvix lightweight first-party site visit beacon.
 * Runs asynchronously during idle time, never blocks rendering or interaction,
 * and silently ignores any network or storage error.
 */
(function () {
  'use strict';

  var VID_KEY = 'lrx_vid_v1';
  var DEDUP_KEY = 'lrx_vt_v1';
  var UTM_KEY = 'lrx_utm_v1';
  var SESSION_KEY = 'liorvix.auth.session.v1';
  var DEDUP_MS = 10 * 60 * 1000;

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

  function readAccessToken() {
    try {
      var raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return '';
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.access_token !== 'string' || parsed.access_token.length < 20) {
        return '';
      }
      if (parsed.expires_at && Number(parsed.expires_at) * 1000 < Date.now() - 30000) {
        return '';
      }
      return parsed.access_token;
    } catch (_e) {
      return '';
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

  function shouldSkip(path) {
    if (path === '/admin' || path.indexOf('/admin/') === 0) return true;
    try {
      var raw = window.sessionStorage.getItem(DEDUP_KEY);
      var map = raw ? JSON.parse(raw) : {};
      var now = Date.now();
      var prev = Number(map && map[path] ? map[path] : 0);
      if (prev && now - prev < DEDUP_MS) return true;
      map[path] = now;
      var keys = Object.keys(map);
      if (keys.length > 24) {
        keys.sort(function (a, b) { return Number(map[a] || 0) - Number(map[b] || 0); });
        for (var i = 0; i < keys.length - 16; i++) delete map[keys[i]];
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

  function sendVisit() {
    try {
      var path = currentPath();
      if (shouldSkip(path)) return;
      var utm = readUtm();
      var payload = JSON.stringify({
        path: path,
        referrer: document.referrer || '',
        visitorId: getVisitorId(),
        utmSource: utm.utmSource || undefined,
        utmMedium: utm.utmMedium || undefined,
        utmCampaign: utm.utmCampaign || undefined,
        screenWidth: window.innerWidth || (window.screen && window.screen.width) || undefined,
      });

      var url = endpointUrl();
      var token = readAccessToken();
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
    } catch (_e) {}
  }

  function scheduleInitial() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(sendVisit, { timeout: 1500 });
    } else {
      window.setTimeout(sendVisit, 400);
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    scheduleInitial();
  } else {
    document.addEventListener('DOMContentLoaded', scheduleInitial, { once: true });
  }

  var hashTimer = 0;
  window.addEventListener('hashchange', function () {
    if (currentPath().indexOf('/app') !== 0) return;
    window.clearTimeout(hashTimer);
    hashTimer = window.setTimeout(sendVisit, 500);
  });
})();
