/*
 * Liorvix lightweight first-party behavior, attribution & RUM telemetry (A3-2).
 * Depends passively on window.__LRX_VISIT__ (visit.js). Batches search queries,
 * job views, official apply clicks, company views, auth funnel prompts, mobile
 * desktop-gate copies, first-touch signup attribution, and real-user Web Vitals.
 */
(function () {
  'use strict';

  var ATTR_SYNC_KEY = 'lrx_attr_sync_v1';
  var FLUSH_DELAY_MS = 2500;
  var MAX_BATCH = 12;

  var queue = [];
  var flushTimer = 0;
  var rumSent = false;
  var lcpValue = null;
  var fcpValue = null;
  var lastSearchKey = '';
  var lastCompanyKey = '';
  var searchTimer = 0;
  var authMaskWasOn = false;

  function visitApi() {
    return window.__LRX_VISIT__ || null;
  }

  function currentPath() {
    var v = visitApi();
    return v && typeof v.getCurrentPath === 'function' ? v.getCurrentPath() : (location.pathname || '/');
  }

  function isAdmin() {
    var p = currentPath();
    return p === '/admin' || p.indexOf('/admin/') === 0;
  }

  function flushQueue(extraBody) {
    if (flushTimer) { window.clearTimeout(flushTimer); flushTimer = 0; }
    var v = visitApi();
    if (!v || isAdmin() || (v.isAutomated && v.isAutomated())) { queue = []; return; }
    if (!queue.length && !extraBody) return;

    var batch = queue.splice(0, MAX_BATCH);
    var env = v.getEnvContext ? v.getEnvContext() : {};
    var body = Object.assign({
      visitorId: v.getVisitorId(),
      sessionId: v.getSessionId(),
      path: currentPath(),
      clientTz: env.clientTz,
      screenWidth: env.screenWidth,
      events: batch,
    }, extraBody || {});

    v.postPayload(v.getApiBase() + '/api/site/event', JSON.stringify(body), v.getAuthToken());
    if (queue.length > 0) {
      flushTimer = window.setTimeout(function () { flushQueue(); }, 600);
    }
  }

  function track(eventName, data) {
    try {
      if (!eventName || isAdmin()) return;
      var name = String(eventName);
      var v = visitApi();
      if (v && v.isAutomated && v.isAutomated()) return;
      if (name !== 'web_vitals' && v && typeof v.touchActivity === 'function') {
        v.touchActivity();
      }
      var item = Object.assign({ eventName: name, path: currentPath() }, data || {});
      queue.push(item);
      if (queue.length >= MAX_BATCH || name === 'apply_click' || name === 'auth_success') {
        flushQueue();
        return;
      }
      if (!flushTimer) {
        flushTimer = window.setTimeout(function () { flushQueue(); }, FLUSH_DELAY_MS);
      }
    } catch (_e) {}
  }

  function syncFirstTouchAttribution(isExplicitAuth) {
    try {
      var v = visitApi();
      if (!v || isAdmin()) return;
      var token = v.getAuthToken();
      if (!token) return;
      var tokenSig = token.slice(-16);
      if (!isExplicitAuth) {
        try {
          if (window.localStorage.getItem(ATTR_SYNC_KEY) === tokenSig) return;
        } catch (_e) {}
      }
      var ft = v.getFirstTouch ? v.getFirstTouch() : null;
      if (!ft) return;
      try { window.localStorage.setItem(ATTR_SYNC_KEY, tokenSig); } catch (_e) {}
      if (isExplicitAuth) {
        queue.push({ eventName: 'auth_success', path: currentPath(), meta: { via: currentPath() === '/login' ? 'login_page' : 'modal' } });
      }
      flushQueue({ firstTouch: ft });
    } catch (_e) {}
  }

  function initRumObserver() {
    if (typeof window.PerformanceObserver === 'function') {
      try {
        var lcpObs = new PerformanceObserver(function (list) {
          var entries = list.getEntries();
          var last = entries[entries.length - 1];
          if (last && typeof last.startTime === 'number') lcpValue = Math.round(last.startTime);
        });
        lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
      } catch (_e) {}
      try {
        var paintObs = new PerformanceObserver(function (list) {
          var entries = list.getEntries();
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].name === 'first-contentful-paint') {
              fcpValue = Math.round(entries[i].startTime);
            }
          }
        });
        paintObs.observe({ type: 'paint', buffered: true });
      } catch (_e) {}
    }

    window.setTimeout(sendRumOnce, 5500);
  }

  function sendRumOnce() {
    if (rumSent || isAdmin()) return;
    rumSent = true;
    try {
      var nav = (window.performance && typeof performance.getEntriesByType === 'function')
        ? performance.getEntriesByType('navigation')[0]
        : null;
      var ttfbMs = nav && nav.responseStart > 0 && nav.requestStart >= 0
        ? Math.round(nav.responseStart - nav.requestStart)
        : null;
      var domReadyMs = nav && nav.domContentLoadedEventEnd > 0
        ? Math.round(nav.domContentLoadedEventEnd)
        : null;
      if (fcpValue === null && window.performance && typeof performance.getEntriesByName === 'function') {
        var p = performance.getEntriesByName('first-contentful-paint')[0];
        if (p) fcpValue = Math.round(p.startTime);
      }
      if (ttfbMs === null && fcpValue === null && lcpValue === null && domReadyMs === null) return;
      track('web_vitals', {
        ttfbMs: ttfbMs,
        fcpMs: fcpValue,
        lcpMs: lcpValue,
        domReadyMs: domReadyMs,
      });
    } catch (_e) {}
  }

  function checkCompanyHash() {
    try {
      var hash = window.location.hash || '';
      var m = hash.match(/^#company=([^&?]+)/i);
      if (!m || !m[1]) return;
      var company = decodeURIComponent(m[1]).trim().slice(0, 96);
      if (!company || company === lastCompanyKey) return;
      lastCompanyKey = company;
      track('company_view', { companyName: company });
    } catch (_e) {}
  }

  function handleGlobalClick(e) {
    try {
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;

      var copyDesk = target.closest('[data-mob-copy-desktop]');
      if (copyDesk) {
        track('mobile_desktop_copy', { meta: { from: currentPath() } });
        return;
      }

      var anchor = target.closest('a[href^="http"][target="_blank"]');
      if (anchor) {
        var inDetail = Boolean(
          anchor.closest('#jobDlg, #jobMask, #hDetailMask, .jd-apply, .japply, .jd-sticky, .jd-foot') ||
          anchor.classList.contains('japply') ||
          anchor.id === 'jApply'
        );
        if (inDetail) {
          var host = '';
          try { host = new URL(anchor.href).hostname.replace(/^www\./, ''); } catch (_e) {}
          if (host && host !== location.hostname.replace(/^www\./, '')) {
            var activeJob = window.__LRX_ACTIVE_JOB__ || {};
            track('apply_click', {
              jobId: activeJob.id || undefined,
              companyName: activeJob.company || undefined,
              jobCountry: activeJob.country || undefined,
              employmentKind: activeJob.kind || undefined,
              meta: { host: host, title: String(activeJob.title || '').slice(0, 80) },
            });
          }
        }
      }
    } catch (_e) {}
  }

  function watchAuthModal() {
    var mask = document.getElementById('authMask');
    if (!mask || typeof MutationObserver !== 'function') return;
    authMaskWasOn = mask.classList.contains('on');
    var obs = new MutationObserver(function () {
      var isOn = mask.classList.contains('on');
      if (isOn && !authMaskWasOn) {
        var subEl = document.getElementById('amSub');
        var reason = subEl ? String(subEl.textContent || '').trim().slice(0, 80) : '';
        track('auth_prompt', { meta: { reason: reason || 'modal_open' } });
      }
      authMaskWasOn = isOn;
    });
    obs.observe(mask, { attributes: true, attributeFilter: ['class'] });
  }

  function trackSearchDebounced(query, resultCount, meta) {
    var cleanQ = String(query || '').trim().toLowerCase().slice(0, 120);
    var filterTag = meta && meta.filters ? String(meta.filters) : '';
    if (!cleanQ && !filterTag) return;
    var dedup = cleanQ + '|' + filterTag + '|' + String(resultCount);
    if (dedup === lastSearchKey) return;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      lastSearchKey = dedup;
      track('job_search', {
        searchQuery: cleanQ || undefined,
        resultCount: typeof resultCount === 'number' ? resultCount : undefined,
        meta: meta || {},
      });
    }, 900);
  }

  window.lrxTrack = track;
  window.lrxTrackSearch = trackSearchDebounced;

  function boot() {
    initRumObserver();
    watchAuthModal();
    checkCompanyHash();
    window.setTimeout(function () { syncFirstTouchAttribution(false); }, 1800);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });

  document.addEventListener('click', handleGlobalClick, true);
  window.addEventListener('hashchange', checkCompanyHash);
  window.addEventListener('lxr:auth', function (ev) {
    if (ev && ev.detail && ev.detail.signedIn) syncFirstTouchAttribution(true);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      sendRumOnce();
      flushQueue();
    }
  });
  window.addEventListener('pagehide', function () {
    sendRumOnce();
    flushQueue();
  });
})();
