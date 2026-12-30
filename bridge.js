/*
 * LXR bridge: loads real data from the existing Next API and boots the
 * prototype app. app.js is injected immediately so the static shell paints
 * before any API response; jobs are the only blocking dataset and the list
 * renders a skeleton until they arrive. Every response then publishes a
 * `lxr:*` CustomEvent and app.js re-renders the matching slice (no event
 * bindings are repeated). `lxr:bootstrap` fires once all datasets settle.
 */
(function () {
  'use strict';

  var SESSION_KEY = 'liorvix.auth.session.v1';
  var OWNER_KEY = 'liorvix.auth.owner.v1';
  var LOGGED_OUT_KEY = 'liorvix.auth.logged_out.v1';
  var USER_STATE_KEYS = [
    'lrx_app_ats',
    'lrx_app_mock',
    'lrx_app_saved',
    'lrx_app_opt',
    'lrx_app_matchcards',
    'lrx_app_atsreal',
    'lrx_app_atstarget',
    'lrx_app_off',
    'lrx_app_filters',
    'lrx_app_me',
    'lrx_app_res',
    'lrx_app_rescur',
    'lrx_last_view_v1',
    'lxr.jobs.cache.v2',
  ];
  /* 每批取 40 条（2×20 条前端分页），兼顾去重/同公司 cap=2 交错与 1–2s 级首屏和筛选响应。 */
  var PAGE_SIZE = 40;
  var authConfigPromise = null;
  var refreshSessionPromise = null;
  var lastRefreshRejected = false;

  // One-time guard: a failed boot must be retryable without injecting app.js
  // twice (which would duplicate every listener bound inside its IIFE).
  var appLoaded = false;

  function curLocale() {
    return window.LXR_I18N && typeof window.LXR_I18N.getLocale === 'function'
      ? window.LXR_I18N.getLocale()
      : 'en';
  }

  function bt(key, vars, fallback) {
    if (window.LXR_I18N && typeof window.LXR_I18N.t === 'function') {
      return window.LXR_I18N.t(key, vars, fallback);
    }
    return fallback || key;
  }

  function emit(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (e) {
      /* CustomEvent is available in every supported browser; ignore exotic hosts. */
    }
  }

  // Deployment config, injected by /config.js (loaded before this file) as
  // `window.WORKSPACE_CONFIG = { apiBase: '', loginBase: '' }`. Empty defaults
  // mean "same origin": the standalone server proxies /api/* and /login* to the
  // Next app, which is exactly what the old /workspace/ mount did.
  function config() {
    return window.WORKSPACE_CONFIG || {};
  }

  function trimTrailingSlash(value) {
    return String(value == null ? '' : value).replace(/\/+$/, '');
  }

  function apiUrl(path) {
    var base = trimTrailingSlash(config().apiBase);
    var target = String(path == null ? '' : path);
    if (!base) return target;
    if (!target) return base + '/';
    return target.charAt(0) === '/' ? base + target : base + '/' + target;
  }

  // loginBase is only ever a login-entry prefix. Accept `http://host:5200`,
  // `http://host:5200/`, `http://host:5200/old/` and tolerate a stray query or
  // hash on it: keep origin + path, drop `?`/`#` and trailing slashes.
  function loginBasePath(raw) {
    var value = String(raw == null ? '' : raw).trim();
    if (!value) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
      try {
        var parsed = new URL(value);
        return parsed.origin + trimTrailingSlash(parsed.pathname);
      } catch (e) {
        /* fall through to the string form */
      }
    }
    return trimTrailingSlash(value.split(/[?#]/)[0]);
  }

  function belongsToThisOrigin(url) {
    try {
      return new URL(url, location.href).origin === location.origin;
    } catch (e) {
      return true;
    }
  }

  // 401s leave this origin whenever loginBase points at the Next app, so the
  // `next=` round-trip must come back to this document's own path. A root-
  // relative `next` is resolved by the *login* origin, which lands on the old
  // site; when the login page is cross-origin, send this document's absolute
  // URL instead. Note: tokens live in per-origin localStorage, so a
  // cross-origin login does NOT share the session — production must serve both
  // under one origin (same-origin reverse proxy), not two ports.
  function loginUrl() {
    var base = loginBasePath(config().loginBase);
    var back = location.pathname + location.search + location.hash;
    if (base && !belongsToThisOrigin(base)) back = location.origin + back;
    return base + '/login?next=' + encodeURIComponent(back);
  }

  var overlay = null;

  function showOverlay(message, retry) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lxr-boot';
      overlay.setAttribute(
        'style',
        'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;' +
          'justify-content:center;flex-direction:column;gap:14px;background:#F1F0EC;' +
          'color:#001D21;font:500 14px/1.5 Geist,system-ui,sans-serif;'
      );
      document.body.appendChild(overlay);
    }
    overlay.innerHTML = '';
    var spinner = document.createElement('div');
    spinner.setAttribute(
      'style',
      'width:26px;height:26px;border:2px solid rgba(0,29,33,.15);border-top-color:#001D21;' +
        'border-radius:50%;animation:lxr-spin .8s linear infinite'
    );
    if (!document.getElementById('lxr-spin-style')) {
      var style = document.createElement('style');
      style.id = 'lxr-spin-style';
      style.textContent = '@keyframes lxr-spin{to{transform:rotate(360deg)}}';
      document.head.appendChild(style);
    }
    var text = document.createElement('div');
    text.textContent = message;
    overlay.appendChild(spinner);
    overlay.appendChild(text);
    if (retry) {
      var btn = document.createElement('button');
      btn.textContent = bt('ui.retry', null, 'Retry');
      btn.setAttribute(
        'style',
        'margin-top:6px;padding:8px 18px;border:1px solid #001D21;border-radius:999px;' +
          'background:transparent;color:#001D21;font:inherit;cursor:pointer'
      );
      btn.onclick = function () {
        retryBoot();
      };
      overlay.appendChild(btn);
    }
  }

  function hideOverlay() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function fail(error) {
    console.error('[LXR] boot failed', error);
    showOverlay(bt('bridge.loadFailed', { msg: error && error.message ? error.message : bt('bridge.unknownError') }), true);
  }

  function readSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var session = JSON.parse(raw);
      return session && typeof session === 'object' && session.access_token ? session : null;
    } catch (e) {
      return null;
    }
  }

  function ownerOfSession(session) {
    if (!session || typeof session !== 'object') return '';
    var user = session.user && typeof session.user === 'object' ? session.user : null;
    return String((user && (user.id || user.email)) || session.user_id || '').trim();
  }

  function clearUserState() {
    if (typeof queryJobsCache !== 'undefined' && queryJobsCache) queryJobsCache.clear();
    if (typeof pendingFavoriteOps !== 'undefined' && pendingFavoriteOps) pendingFavoriteOps.clear();
    try {
      for (var i = 0; i < USER_STATE_KEYS.length; i++) {
        localStorage.removeItem(USER_STATE_KEYS[i]);
      }
      localStorage.removeItem(OWNER_KEY);
    } catch (e) {}
  }

  function isExplicitlyLoggedOut() {
    try {
      return localStorage.getItem(LOGGED_OUT_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setLoggedOut(on) {
    try {
      if (on) localStorage.setItem(LOGGED_OUT_KEY, '1');
      else localStorage.removeItem(LOGGED_OUT_KEY);
    } catch (e) {}
  }

  function isLocalDevProfile(profile) {
    return Boolean(profile && String(profile.email || '').trim().toLowerCase() === 'local-dev@localhost');
  }

  function shouldSkipGuestLocalDev() {
    return !readSession() && (isExplicitlyLoggedOut() || Boolean(window.LXR && window.LXR._localDevIgnored));
  }

  function writeSession(session) {
    try {
      setLoggedOut(false);
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      var owner = ownerOfSession(session);
      if (owner) localStorage.setItem(OWNER_KEY, owner);
    } catch (e) {}
  }

  function removeSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function ensureSessionIsolation(session) {
    var owner = ownerOfSession(session);
    if (!owner) return false;
    try {
      var prev = localStorage.getItem(OWNER_KEY) || '';
      if (prev && prev !== owner) {
        clearUserState();
        localStorage.setItem(OWNER_KEY, owner);
        /* The module shell may have already read the previous account's
           localStorage into memory before boot() ran. Tell it to drop those
           in-memory user slices too, otherwise a localhost favorites merge can
           write the old account's saved jobs back after the clear. */
        emit('lxr:isolation', { previous: prev, next: owner });
        return true;
      }
      if (!prev) localStorage.setItem(OWNER_KEY, owner);
    } catch (e) {}
    return false;
  }

  function isSessionExpiring(session) {
    if (!session || !session.expires_at) return false;
    return Number(session.expires_at) * 1000 < Date.now() + 60000;
  }

  function token() {
    var session = readSession();
    return session && session.access_token ? session.access_token : null;
  }

  function loadAuthConfig() {
    if (authConfigPromise) return authConfigPromise;
    var p = fetch(apiUrl('/api/auth/config'), { credentials: 'same-origin' })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (c) {
        if (!c || !c.url || !c.anonKey) {
          authConfigPromise = null;
          return null;
        }
        return c;
      })
      .catch(function () {
        authConfigPromise = null;
        return null;
      });
    authConfigPromise = p;
    return p;
  }

  function refreshSession() {
    if (refreshSessionPromise) return refreshSessionPromise;
    var session = readSession();
    lastRefreshRejected = false;
    if (!session || !session.refresh_token) {
      if (session && isSessionExpiring(session)) {
        lastRefreshRejected = true;
        removeSession();
        emit('lxr:auth', { signedIn: false });
      }
      return Promise.resolve(null);
    }
    var p = loadAuthConfig()
      .then(function (cfg) {
        if (!cfg || !cfg.url || !cfg.anonKey) return null;
        var base = String(cfg.url).replace(/\/+$/, '');
        return fetch(base + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.anonKey,
          },
          body: JSON.stringify({ refresh_token: session.refresh_token }),
        })
          .then(function (r) {
            return r.json().catch(function () {
              return null;
            }).then(function (d) {
              return { ok: r.ok, status: r.status, data: d };
            });
          })
          .then(function (res) {
            if (res.ok && res.data && res.data.access_token) {
              var nextSession = Object.assign({}, session, res.data);
              writeSession(nextSession);
              lastRefreshRejected = false;
              emit('lxr:auth', { signedIn: true, refreshed: true });
              return nextSession.access_token;
            }
            // 仅在认证服务明确拒绝 refresh_token（400/401）时才清会话；
            // 5xx / 代理超时等瞬时故障保留本地会话，防止刷新页面误掉登录。
            if (res.status === 400 || res.status === 401) {
              lastRefreshRejected = true;
              removeSession();
              emit('lxr:auth', { signedIn: false });
            }
            return null;
          });
      })
      .catch(function () {
        // 网络抖动 / 代理暂不可达：保留本地 session，不强制登出。
        lastRefreshRejected = false;
        return null;
      })
      .then(
        function (result) {
          refreshSessionPromise = null;
          return result;
        },
        function (err) {
          refreshSessionPromise = null;
          throw err;
        }
      );
    refreshSessionPromise = p;
    return p;
  }

  function prepareAccessToken() {
    var session = readSession();
    if (!session || !session.access_token) return Promise.resolve(null);
    if (isSessionExpiring(session) && session.refresh_token) {
      return refreshSession();
    }
    return Promise.resolve(session.access_token);
  }

  function signOut(redirectTo) {
    var session = readSession();
    var target = redirectTo || '/login';
    var revoke = Promise.resolve();
    if (session && session.access_token) {
      revoke = loadAuthConfig()
        .then(function (cfg) {
          if (!cfg || !cfg.url || !cfg.anonKey) return;
          var base = String(cfg.url).replace(/\/+$/, '');
          return fetch(base + '/auth/v1/logout', {
            method: 'POST',
            headers: {
              apikey: cfg.anonKey,
              Authorization: 'Bearer ' + session.access_token,
            },
          });
        })
        .catch(function () {});
    }
    var timeout = new Promise(function (resolve) {
      setTimeout(resolve, 1200);
    });
    return Promise.race([revoke, timeout]).then(function () {
      removeSession();
      clearUserState();
      setLoggedOut(true);
      if (window.LXR) {
        window.LXR._localDevIgnored = false;
        window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
        window.LXR.profile = null;
        window.LXR.meProfile = null;
        window.LXR.credits = null;
        window.LXR.creditsReady = false;
        window.LXR.resumeItems = [];
        window.LXR.resumesById = new Map();
        window.LXR.resumesReady = false;
        window.LXR.favoriteIds = new Set();
        window.LXR.favoriteJobs = [];
        window.LXR.favoritesReady = false;
        window.LXR.savedKeys = new Set();
      }
      emit('lxr:auth', { signedIn: false });
      location.href = target;
    });
  }

  function api(path, options) {
    var opts = options || {};
    var optionalAuth = Boolean(opts.optionalAuth);

    function sendWithToken(accessToken, retried) {
      var headers = new Headers(opts.headers || {});
      headers.set('X-Liorvix-Locale', curLocale());
      if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
      if (opts.body && typeof opts.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      var fetchOpts = Object.assign({}, opts, { headers: headers, credentials: 'same-origin' });
      delete fetchOpts.optionalAuth;
      return fetch(apiUrl(path), fetchOpts).then(function (response) {
        if (response.status === 401) {
          var current = readSession();
          // 并发请求中如果别的请求刚刷新完 token，直接拿最新 token 重试，避免重复消耗 refresh_token。
          if (!retried && accessToken && current && current.access_token && current.access_token !== accessToken) {
            return sendWithToken(current.access_token, true);
          }
          if (!retried && current && current.refresh_token) {
            return refreshSession().then(function (nextToken) {
              if (nextToken) return sendWithToken(nextToken, true);
              if (!lastRefreshRejected && readSession()) {
                var transientErr = new Error(bt('bridge.authTransient'));
                transientErr.status = 503;
                transientErr.transient = true;
                throw transientErr;
              }
              return handleAuthExpired(optionalAuth, Boolean(accessToken));
            });
          }
          return handleAuthExpired(optionalAuth, Boolean(accessToken));
        }
        if (!response.ok) {
          return response.json().catch(function () {
            return null;
          }).then(function (errData) {
            var errObj = errData && typeof errData.error === 'object' && errData.error ? errData.error : null;
            var serverMsg =
              errData && typeof errData.error === 'string'
                ? errData.error
                : errObj && typeof errObj.message === 'string'
                  ? errObj.message
                  : errData && typeof errData.message === 'string'
                    ? errData.message
                    : '';
            var serverCode =
              (errData && errData.code) || (errObj && errObj.code) || '';
            var error = new Error(serverMsg || ('HTTP ' + response.status + ' ' + path));
            error.status = response.status;
            if (serverCode) error.code = serverCode;
            if (serverMsg) error.serverMessage = serverMsg;
            throw error;
          });
        }
        return response;
      });
    }

    return prepareAccessToken().then(function (accessToken) {
      return sendWithToken(accessToken, false);
    });
  }

  /* 401 的统一出口：清会话 → 通知页面（就地登录框）或直接跳登录页。
     `optionalAuth` 的请求只抛「未登录」，不跳转（见 api() / SSE 的用法）。 */
  function handleAuthExpired(optionalAuth, sentToken) {
    if (optionalAuth && !sentToken) {
      var guestErr = new Error(bt('bridge.notSignedIn'));
      guestErr.status = 401;
      guestErr.unauthenticated = true;
      throw guestErr;
    }
    var hadSession = Boolean(readSession());
    if (hadSession && sentToken) {
      removeSession();
      clearUserState();
    }
    if (window.LXR) {
      window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
    }
    clearUserSlicesAsGuest();
    if (hadSession || !optionalAuth) {
      emit('lxr:auth', { signedIn: false, reason: '401' });
    }
    if (optionalAuth) {
      var unauthError = new Error(bt('bridge.notSignedIn'));
      unauthError.status = 401;
      unauthError.unauthenticated = true;
      throw unauthError;
    }
    if (window.LXR && typeof window.LXR.onAuthRequired === 'function') {
      window.LXR.onAuthRequired();
      var authErr = new Error(bt('bridge.sessionExpired'));
      authErr.status = 401;
      authErr.unauthenticated = true;
      throw authErr;
    }
    location.href = loginUrl();
    throw new Error(bt('bridge.sessionExpiredShort'));
  }

  /* ---------- 岗位的结构字段：只认服务端受控词表 ----------
     country_code / employment_kind / workplace_mode / direction 都是服务端落库或在
     视图里算好的 canonical 值（迁移 0161 / 0173 / 0181）。这里不再用正则从地点、标题里
     二次推断：推断结果和筛选谓词永远是两套，列表与筛选器会对不上。
     缺值一律留空串，展示层写「未标注」。 */

  /* ISO-3166 alpha-2 大写；unknown / 空 / 非两位码都按「未知」处理 */
  function countryCode(raw) {
    var code = String(raw == null ? '' : raw).trim().toUpperCase();
    return /^[A-Z]{2}$/.test(code) ? code : '';
  }

  var LEVEL_LABEL = { intern: 'Intern', entry: 'Entry', mid: 'Mid', senior: 'Senior', lead: 'Lead' };

  /* 级别 = 服务端 card_v2.level 的原值换成展示文案；没有就留空 */
  function mapLevel(level) {
    return LEVEL_LABEL[level] || '';
  }

  /* 工作方式 = 服务端 card_v2.location.workModel，取值就是接口参数 mode 的拼写 */
  function mapMode(workModel) {
    return workModel === 'remote' || workModel === 'hybrid' || workModel === 'onsite' ? workModel : '';
  }

  function mapSalary(salary) {
    if (!salary || typeof salary.min !== 'number') return { pay: 0, payMax: 0, payText: '' };
    var min = salary.min;
    var max = typeof salary.max === 'number' ? salary.max : null;
    var yearlyMin = salary.interval === 'hour' ? min * 2080 : salary.interval === 'month' ? min * 12 : min;
    var yearlyMax =
      max == null ? null : salary.interval === 'hour' ? max * 2080 : salary.interval === 'month' ? max * 12 : max;
    var pay = Math.round(yearlyMin / 1000);
    var payMax = yearlyMax == null ? pay : Math.round(yearlyMax / 1000);
    var text;
    if (salary.interval === 'hour') {
      text = salary.currency + ' ' + min + (max == null ? '' : ' - ' + max) + ' / hr';
    } else {
      text =
        salary.currency +
        ' ' +
        Math.round(yearlyMin / 1000) +
        'K' +
        (yearlyMax == null ? '' : ' - ' + Math.round(yearlyMax / 1000) + 'K') +
        ' / yr';
    }
    return { pay: pay, payMax: payMax, payText: text };
  }

  function mapJob(job) {
    var card = job.card_v2 || job.card;
    if (!card) return null;
    var company = card.company || {};
    var name = company.name || job.company || bt('bridge.unknownCompany');
    var salary = mapSalary(card.salary);
    var mode = card.location && card.location.workModel;
    var posted = card.postedAt || job.posted_at || job.first_seen_at || job.created_at || null;
    var postedMs = posted ? Date.parse(posted) : NaN;
    var postedTs = Number.isFinite(postedMs) ? postedMs : null;
    var ago = postedTs !== null ? Math.max(1, Math.round((Date.now() - postedTs) / 60000)) : 0;
    var industry = Array.isArray(company.industry) ? company.industry[0] : company.industry;
    var industryText = industry || '';
    if (company.fundingStage) industryText += (industryText ? ' · ' : '') + company.fundingStage;

    /* 公司基础画像（card_v2.company）：
       一句话简介 / 规模 / 上市状态 / 交易所 / 代码 / 官网。
       后端给什么就用什么，缺的保持空串或 null——不在这里编默认值，
       尤其 listedStatus='unknown' 不能当成「未上市」，ticker/exchange/website 也常为 null。 */
    var oneLiner = typeof company.oneLiner === 'string' ? company.oneLiner.trim() : '';
    var employeeRange = typeof company.employeeRange === 'string' ? company.employeeRange.trim() : '';
    var employees = typeof company.employees === 'number' && Number.isFinite(company.employees)
      ? company.employees
      : null;
    var listedStatus =
      company.listedStatus === 'public' || company.listedStatus === 'private' ? company.listedStatus : 'unknown';
    var ticker = typeof company.ticker === 'string' && company.ticker.trim() ? company.ticker.trim() : null;
    var exchange = typeof company.exchange === 'string' && company.exchange.trim() ? company.exchange.trim() : null;
    var website = typeof company.website === 'string' && company.website.trim() ? company.website.trim() : null;
    var direction = job.direction || job.direction_category || '';
    var skills = (card.skills || []).map(function (skill) {
      return skill && skill.name ? skill.name : String(skill || '');
    });
    /* 列表卡上的三个「决定性事实」：薪资 / 截止 / Sponsor。
       缺就是缺，不在这里编默认值——展示层统一写「未公开 / 未标注 / 未知」。 */
    var sponsorKind =
      (card.sponsorship && card.sponsorship.kind) ||
      (typeof job.sponsorship === 'string' ? job.sponsorship : '') ||
      'unknown';

    /* 用工类型：优先列表行的 employment_kind（服务端 canonical 列），没有时退回卡片已归一的
       card_v2.employment。'unknown' 表示服务端也没归出来，不当成一个类型带下去。 */
    var kind = String(job.employment_kind || card.employment || '');
    if (kind === 'unknown') kind = '';

    return {
      id: String(card.id || job.id || ''),
      c: name,
      i: String(name).trim().charAt(0).toUpperCase() || '?',
      title: card.title || job.title || bt('bridge.untitledRole'),
      ind: industryText,
      city: (card.location && card.location.label) || job.region || '—',
      /* 公司画像：onel 简介 / sz 规模档 / emp 精确人数 / lst 上市状态 / tick 代码 / exch 交易所 / web 官网 */
      onel: oneLiner,
      sz: employeeRange,
      emp: employees,
      lst: listedStatus,
      tick: ticker,
      exch: exchange,
      web: website,
      /* 公司 logo：优先列表行给的官方头像，其次卡片里的公司头像；缺失时前端退回首字母块 */
      logo: String(job.logo_url || company.logoUrl || ''),
      logoFallback: String(job.logo_fallback_url || company.logoFallbackUrl || ''),
      /* 结构字段，值 = 服务端词表原值（见文件上方「岗位的结构字段」）：
         cc 国家码 / dir 方向 / kind 用工类型 / mode 工作方式 / level 级别 */
      cc: countryCode(job.country_code),
      dir: direction,
      domain: typeof job.specialty_domain === 'string' ? job.specialty_domain : '',
      tracks: Array.isArray(job.specialty_tags) ? job.specialty_tags.filter(Boolean) : [],
      func: typeof job.job_function === 'string' ? job.job_function : '',
      kind: kind,
      mode: mapMode(mode),
      level: mapLevel(card.level),
      expMin: typeof job.experience_min_years === 'number' && Number.isFinite(job.experience_min_years)
        ? job.experience_min_years
        : null,
      expBand: typeof job.experience_band === 'string' ? job.experience_band : '',
      exp: job.experience_min_years
        ? bt('bridge.expMin', { n: job.experience_min_years })
        : job.experience_max_years
          ? bt('bridge.expMax', { n: job.experience_max_years })
          : '',
      pay: salary.pay,
      payMax: salary.payMax,
      payUsdMin: typeof job.salary_usd_min === 'number' && Number.isFinite(job.salary_usd_min)
        ? Math.round(job.salary_usd_min / 1000)
        : null,
      payUsdMax: typeof job.salary_usd_max === 'number' && Number.isFinite(job.salary_usd_max)
        ? Math.round(job.salary_usd_max / 1000)
        : null,
      payUsd: typeof job.salary_usd_max === 'number' && Number.isFinite(job.salary_usd_max)
        ? Math.round(job.salary_usd_max / 1000)
        : (typeof job.salary_usd_min === 'number' && Number.isFinite(job.salary_usd_min)
          ? Math.round(job.salary_usd_min / 1000)
          : null),
      payText: salary.payText || job.salary_range || bt('bridge.salaryNegotiable'),
      payBench:
        job.salary_benchmark && typeof job.salary_benchmark === 'object' && typeof job.salary_benchmark.p50 === 'number'
          ? job.salary_benchmark
          : null,
      postedAt: posted,
      postedTs: postedTs,
      ago: ago,
      fresh: postedTs !== null && ago > 0 && ago < 1440,
      visa: card.sponsorship && (card.sponsorship.kind === 'explicit' || card.sponsorship.kind === 'likely'),
      sponsor: sponsorKind,
      sponsorSignal: card.sponsorship || null,
      deadline: job.valid_through || card.validThrough || card.valid_through || '',
      tags: [],
      skills: skills,
      url: card.detailHref || (job.id ? '/jobs/' + job.id : ''),
      isOffline: job.is_active === false || job.is_closed === true || card.isActive === false,
      favoritedAt: job.favorited_at || null,
      locGroup: (job.location_group && typeof job.location_group === 'object' && Array.isArray(job.location_group.locations) && job.location_group.locations.length >= 2)
        ? {
            count: Number(job.location_group.count) || job.location_group.locations.length,
            distinctLocations: Number(job.location_group.distinct_locations) || job.location_group.locations.length,
            locations: job.location_group.locations.map(function (loc) {
              return {
                id: String(loc.id || ''),
                label: String(loc.label || ''),
                cc: countryCode(loc.country_code),
                city: String(loc.city || ''),
                mode: mapMode(loc.workplace_type),
                payText: String(loc.salary_range || ''),
                postedAt: String(loc.posted_at || ''),
              };
            }),
          }
        : null,
    };
  }

  /* ---------------------------------------------------------------- 岗位详情
   * GET /api/jobs/{id} → { job, linkCheck }. The detail payload is ~20 KB and
   * takes 1–4 s, so the app calls it only when a drawer opens. A 30 s memory
   * cache keeps re-opening the same card instant; failures are never cached.
   * `options.signal` lets the drawer abort in-flight reads on close.
   */
  var JOB_DETAIL_TTL = 180000;
  var jobDetailCache = new Map();

  function detailText(value) {
    return typeof value === 'string' ? value : '';
  }

  function detailNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    var number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function mapJobDetail(payload) {
    var job = payload && payload.job ? payload.job : payload;
    if (!job || job.id === null || job.id === undefined || job.id === '') {
      var invalid = new Error(bt('bridge.detailMissing'));
      invalid.status = 502;
      throw invalid;
    }
    var rawProfile =
      job.company_profile && typeof job.company_profile === 'object'
        ? job.company_profile
        : null;
    var hasProfile = Boolean(
      rawProfile
      && (
        rawProfile.description
        || rawProfile.industry
        || rawProfile.size_band
        || rawProfile.hq_country
        || rawProfile.website
        || (typeof rawProfile.employees === 'number' && rawProfile.employees > 0)
        || (typeof rawProfile.active_jobs === 'number' && rawProfile.active_jobs > 0)
        || rawProfile.listed_status === 'public'
        || rawProfile.listed_status === 'private'
      )
    );
    var profile = hasProfile ? rawProfile : null;
    return {
      id: String(job.id),
      title: detailText(job.title),
      company: detailText(job.company),
      region: detailText(job.region),
      direction: detailText(job.direction),
      description: detailText(job.description),
      requirements: detailText(job.requirements),
      overview: detailText(job.overview),
      responsibilities: detailText(job.responsibilities),
      nice_to_have: detailText(job.nice_to_have),
      requirements_structured:
        job.requirements_structured && typeof job.requirements_structured === 'object'
          ? job.requirements_structured
          : null,
      salary_range: detailText(job.salary_range),
      valid_through: job.valid_through || null,
      sponsorship: detailText(job.sponsorship) || 'unknown',
      sponsorship_signal:
        job.sponsorship_signal && typeof job.sponsorship_signal === 'object' ? job.sponsorship_signal : null,
      posted_at: job.posted_at || null,
      experience_text: detailText(job.experience_text),
      experience_min_years: detailNumber(job.experience_min_years),
      experience_max_years: detailNumber(job.experience_max_years),
      employment_kind: detailText(job.employment_kind),
      employment_type: detailText(job.employment_type),
      workplace_type: detailText(job.workplace_type),
      job_url: detailText(job.job_url),
      logo_url: detailText(job.logo_url),
      logo_fallback_url: detailText(job.logo_fallback_url),
      company_profile: profile,
      salary_benchmark:
        job.salary_benchmark && typeof job.salary_benchmark === 'object' ? job.salary_benchmark : null,
      intelligence:
        job.intelligence && typeof job.intelligence === 'object' ? job.intelligence : null,
      field_evidence: job.field_evidence && typeof job.field_evidence === 'object' ? job.field_evidence : null,
      linkCheck: (payload && payload.linkCheck) || null,
    };
  }

  function jobDetail(id, options) {
    var key = String(id === null || id === undefined ? '' : id);
    var opts = options || {};
    if (!/^\d+$/.test(key)) {
      var invalid = new Error(bt('bridge.invalidJobId'));
      invalid.status = 400;
      return Promise.reject(invalid);
    }
    var cached = jobDetailCache.get(key);
    if (cached && Date.now() - cached.at < JOB_DETAIL_TTL) return Promise.resolve(cached.data);
    return api('/api/jobs/' + encodeURIComponent(key), { signal: opts.signal })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var detail = mapJobDetail(payload);
        jobDetailCache.set(key, { at: Date.now(), data: detail });
        return detail;
      });
  }

  function clearJobDetailCache(id) {
    if (id === undefined || id === null) jobDetailCache.clear();
    else jobDetailCache.delete(String(id));
  }

  function refreshSavedKeys() {
    var keys = new Set();
    var ids = window.LXR.favoriteIds || new Set();
    (window.LXR.favoriteJobs || []).forEach(function (job) {
      if (job && ids.has(String(job.id))) keys.add(job.c + '|' + job.title);
    });
    (window.LXR.jobs || []).forEach(function (job) {
      if (job && ids.has(String(job.id))) keys.add(job.c + '|' + job.title);
    });
    window.LXR.savedKeys = keys;
  }

  function refreshIndex() {
    var prev = window.LXR.idByKey instanceof Map ? window.LXR.idByKey : new Map();
    var idByKey = new Map();
    if (prev.size <= 2000) {
      prev.forEach(function (id, k) { idByKey.set(k, id); });
    }
    (window.LXR.favoriteJobs || []).forEach(function (job) {
      if (job && job.id) idByKey.set(job.c + '|' + job.title, job.id);
    });
    (window.LXR.jobs || []).forEach(function (job) {
      if (job && job.id) idByKey.set(job.c + '|' + job.title, job.id);
    });
    window.LXR.idByKey = idByKey;
    refreshSavedKeys();
  }

  function mapResume(resume) {
    var when = resume.updated_at || resume.created_at;
    var date = when ? new Date(when) : null;
    var upd = date && !Number.isNaN(date.getTime())
      ? (window.LXR_I18N && window.LXR_I18N.fmtDate ? window.LXR_I18N.fmtDate(date, { month: 'short', day: 'numeric' }) : date.toISOString().slice(0, 10))
      : bt('bridge.unknown');
    var segmentation = resume.segmentation && typeof resume.segmentation === 'object' ? resume.segmentation : null;
    var profile = resume.profile && typeof resume.profile === 'object' ? resume.profile : null;
    var intention = (profile && profile.intention) || {};
    var status = resume.processing_status || 'ready';
    var confirmed = (status === 'ready' || status === 'needs_confirmation') && resume.segmentation_confirmed === true;
    var needsConfirmation = !confirmed && (status === 'needs_confirmation' || status === 'ready');
    return {
      id: 'r' + resume.id,
      name: resume.file_name || bt('bridge.resumeNum', { id: resume.id }),
      folder: 'f0',
      ver: resume.is_primary ? bt('bridge.primaryResume') : bt('bridge.originalResume'),
      isPrimary: Boolean(resume.is_primary),
      vnum: 1,
      size: '—',
      upd: upd,
      score: null,
      jobKey: null,
      job: bt('bridge.generalVersion'),
      accept: null,
      realId: resume.id,
      processingStatus: status,
      processingStage: resume.processing_stage || '',
      processingError: resume.processing_error || '',
      segmentationConfirmed: resume.segmentation_confirmed === true,
      needsConfirmation: needsConfirmation,
      // AI 选岗筛选条的默认值：只带和筛选直接相关的小字段，不把整份
      // profile 写进 localStorage（简历页会把 resumeItems 缓存成 resData）。
      match: {
        regions: Array.isArray(segmentation && segmentation.regions) ? segmentation.regions.slice(0, 8) : [],
        careerStage: (segmentation && segmentation.careerStage) || null,
        visaStatus: typeof intention.visaStatus === 'string' ? intention.visaStatus : '',
        roles: Array.isArray(intention.roles) ? intention.roles.slice(0, 4) : [],
      },
      // 详情页的匹配分只在「画像已确认」时请求：未确认时接口会 409，
      // 前端应当直接给引导而不是打一次必然失败的请求。
      confirmed: confirmed,
    };
  }

  function visaLabel(value) {
    var labels = {
      us_h1b: bt('bridge.visa.us_h1b'),
      us_opt: 'F-1 OPT',
      us_stem_opt: 'F-1 STEM OPT',
      us_cpt: 'F-1 CPT',
      us_gc: bt('bridge.visa.us_gc'),
      us_citizen: bt('bridge.visa.us_citizen'),
      uk_graduate: bt('bridge.visa.uk_graduate'),
    };
    if (!value) return '';
    return labels[String(value).toLowerCase()] || String(value).replace(/_/g, ' ');
  }

  function resumeFacts(resume) {
    var info = resume.user_info || {};
    var profile = resume.profile || {};
    var education = (profile.education && profile.education[0]) || {};
    var intent = profile.intention || {};
    var account = window.LXR.profile || {};
    var locations = (intent.locations || [])
      .map(function (code) {
        var c = String(code || '').toUpperCase();
        if (!c) return '';
        if (window.LXR_I18N && window.LXR_I18N.fmtCountry) return window.LXR_I18N.fmtCountry(c, c);
        return c;
      })
      .filter(Boolean);
    var skills = [];
    (info.skills || []).forEach(function (group) {
      String(group)
        .split(/[,;:]/)
        .forEach(function (part) {
          var token = part.trim();
          if (token && token.length <= 24 && skills.indexOf(token) < 0) skills.push(token);
        });
    });
    var accountMail = account.email || '';
    var mail = accountMail && !/@localhost$/.test(accountMail) ? accountMail : info.email || accountMail;
    return {
      name: account.displayName || info.name || '',
      mail: mail,
      school: info.school || education.school || '',
      major: [info.degree || education.degree, info.major || education.major].filter(Boolean).join(' · '),
      cohort: education.endYear ? bt('bridge.cohortYear', { year: education.endYear }) : '',
      visa: visaLabel(intent.visaStatus),
      loc: [info.region || '', locations.join(' / ')].filter(Boolean).join(' · '),
      type: 'Full-time',
      roles: (intent.roles || []).slice(0, 3),
      stack: skills.slice(0, 8),
      count: Object.keys(info).length,
    };
  }

  function mapMeProfile(resume) {
    var facts = resumeFacts(resume);
    return {
      name: facts.name,
      mail: facts.mail,
      school: facts.school,
      major: facts.major,
      cohort: facts.cohort,
      visa: facts.visa,
      loc: facts.loc,
      type: facts.type,
      roles: facts.roles,
      stack: facts.stack,
      fieldsCount: facts.count,
      upd: bt('bridge.fromResume'),
    };
  }

  function uploadResume(file) {
    var form = new FormData();
    form.append('file', file, file.name);
    return api('/api/resume', { method: 'POST', body: form })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var resume = payload && payload.resume ? payload.resume : payload;
        if (!resume || !resume.id) throw new Error(bt('bridge.uploadEmpty'));
        return resume;
      });
  }

  function optimizeStreamError(event) {
    var message = (event && typeof event.error === 'string' && event.error)
      || bt('bridge.optFailed');
    var error = new Error(message);
    error.serverMessage = message;
    if (event && event.status != null) error.status = event.status;
    if (event && event.code) error.code = event.code;
    return error;
  }

  // Reads one optimize stream. `result` resolves with its data; an `error`
  // event rejects with the server's human message / status / code. Only
  // stage/progress events are forwarded to options.onEvent.
  function readOptimizeStream(response, onEvent) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function settle(fn, value) {
        if (settled) return;
        settled = true;
        fn(value);
      }
      readSse(response, function (event) {
        if (!event || settled) return;
        if (event.type === 'stage' || event.type === 'progress') {
          if (typeof onEvent !== 'function') return;
          try { onEvent(event); } catch (e) {}
          return;
        }
        if (event.type === 'result') {
          settle(resolve, event.data);
          return;
        }
        if (event.type === 'error') settle(reject, optimizeStreamError(event));
      }).then(function () {
        if (!settled) settle(reject, new Error(bt('bridge.optStreamEmpty')));
      }, function (error) {
        settle(reject, error);
      });
    });
  }

  function optimizeResume(payload, options) {
    var opts = options || {};
    var body = Object.assign({ locale: curLocale() }, payload || {}, { stream: true });
    return api('/api/ai/optimize', {
      method: 'POST',
      headers: { Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal: opts.signal,
    }).then(function (response) {
      var contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (contentType.indexOf('text/event-stream') >= 0) {
        return readOptimizeStream(response, opts.onEvent);
      }
      return response.json();
    });
  }

  function optimizeJobOptions() {
    return api('/api/optimize/job-options', { optionalAuth: true })
      .then(function (response) {
        return response.json();
      });
  }

  function searchJobJd(payload) {
    return api('/api/jobs/search-jd', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }).then(function (response) {
      return response.json();
    });
  }

  function scoreOptimization(optimizationId) {
    return api('/api/ai/optimize/score', {
      method: 'POST',
      body: JSON.stringify({ optimizationId: Number(optimizationId) }),
    }).then(function (response) {
      return response.json();
    });
  }

  function saveOptimization(optimizationId, resumeData, changeItems) {
    return api('/api/ai/optimize', {
      method: 'PATCH',
      body: JSON.stringify({ optimizationId: optimizationId, resumeData: resumeData, changeItems: changeItems }),
    }).then(function (response) {
      return response.json();
    });
  }

  function deleteOptimization(optimizationId) {
    return api('/api/ai/optimize', {
      method: 'DELETE',
      body: JSON.stringify({ optimizationId: Number(optimizationId) }),
    }).then(function (response) {
      return response.json();
    });
  }

  function optimizeHistory(resumeId, jobId, options) {
    var opts = options || {};
    var params = new URLSearchParams();
    if (resumeId) params.set('resumeId', String(resumeId));
    if (jobId) params.set('jobId', String(jobId));
    if (opts.limit) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined && opts.offset !== null) params.set('offset', String(opts.offset));
    return api('/api/ai/optimize?' + params.toString())
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        var list = Array.isArray(data) ? data : (Array.isArray(data && data.optimizations) ? data.optimizations : []);
        return { optimizations: list, hasMore: Boolean(data && data.hasMore) };
      });
  }

  /* 诊断：零 LLM、零积分、可复现（契约见 docs/ats-diagnose-contract.md §1）。
     走 api() 所以 401 仍会 refresh 一次再跳登录。 */
  function diagnoseAts(payload) {
    var body = Object.assign({ locale: curLocale() }, payload || {});
    return api('/api/ai/optimize/diagnose', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(function (response) {
      return response.json();
    });
  }

  /* Content-Disposition: attachment; filename*=UTF-8''<percent-encoded> */
  function fileNameFromDisposition(header, fallback, format) {
    var ext = format === 'docx' ? '.docx' : format === 'md' ? '.md' : '.txt';
    var raw = String(header == null ? '' : header);
    var name = '';
    var star = raw.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
    if (star) {
      try {
        name = decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
      } catch (e) {
        name = star[1].trim().replace(/^"|"$/g, '');
      }
    }
    if (!name) {
      var plain = raw.match(/filename\s*=\s*"([^"]+)"/i) || raw.match(/filename\s*=\s*([^;]+)/i);
      if (plain) name = plain[1].trim().replace(/^"|"$/g, '');
    }
    if (!name) {
      var base = String(fallback == null ? '' : fallback).replace(/[^\w\u4e00-\u9fff-]+/g, '_').replace(/^_+|_+$/g, '');
      name = (base || 'ats-resume') + ext;
    }
    return name;
  }

  /* 导出：要拿二进制 Blob，不能走 api()（它会 response.json()）。
     鉴权头 / 401 刷新 / 错误信封都与 api() 保持一致。 */
  function exportOptimization(options) {
    var o = options || {};
    var format = o.format === 'md' || o.format === 'txt' || o.format === 'pdf' ? o.format : 'docx';
    var body = { format: format };
    if (o.optimizationId) body.optimizationId = Number(o.optimizationId);
    if (o.resumeData) body.resumeData = o.resumeData;
    if (o.fileName) body.fileName = String(o.fileName);
    var encoded = JSON.stringify(body);

    function send(accessToken, retried) {
      var headers = new Headers({ 'Content-Type': 'application/json', Accept: '*/*', 'X-Liorvix-Locale': curLocale() });
      if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
      return fetch(apiUrl('/api/ai/optimize/export'), {
        method: 'POST',
        headers: headers,
        body: encoded,
        credentials: 'same-origin',
      }).then(function (response) {
        if (response.status === 401) {
          var current = readSession();
          if (!retried && current && current.refresh_token) {
            return refreshSession().then(function (nextToken) {
              if (nextToken) return send(nextToken, true);
              return handleAuthExpired(false);
            });
          }
          return handleAuthExpired(false);
        }
        if (!response.ok) {
          return response.json().catch(function () {
            return null;
          }).then(function (errData) {
            var serverMsg = errData && typeof errData.error === 'string' ? errData.error : '';
            var error = new Error(serverMsg || ('HTTP ' + response.status + ' /api/ai/optimize/export'));
            error.status = response.status;
            if (serverMsg) error.serverMessage = serverMsg;
            throw error;
          });
        }
        var fileName = fileNameFromDisposition(
          response.headers.get('content-disposition'),
          o.fileName,
          format
        );
        return response.blob().then(function (blob) {
          return { blob: blob, fileName: fileName };
        });
      });
    }

    return prepareAccessToken().then(function (accessToken) {
      return send(accessToken, false);
    });
  }

  function confirmResumeSegmentation(resumeId, body) {
    return api('/api/resume/' + encodeURIComponent(resumeId), {
      method: 'PATCH',
      body: JSON.stringify(body || {}),
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        return loadResumes().then(function () {
          return payload && payload.resume ? payload.resume : payload;
        });
      });
  }

  function setActiveResume(resumeId) {
    return api('/api/resume/active', {
      method: 'PATCH',
      body: JSON.stringify({ resumeId: Number(resumeId) }),
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        return loadResumes().then(function () {
          return payload;
        });
      });
  }

  function reparseResume(resumeId) {
    return api('/api/resume/reparse', {
      method: 'POST',
      body: JSON.stringify({ resumeId: Number(resumeId) }),
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        return loadResumes().then(function () {
          return payload;
        });
      });
  }

  function pruneLocalResume(id) {
    var idStr = String(id == null ? '' : id);
    if (!idStr) return;
    if (window.LXR.resumesById && typeof window.LXR.resumesById.delete === 'function') {
      window.LXR.resumesById.delete(idStr);
    }
    var remaining = Array.isArray(window.LXR.resumeItems)
      ? window.LXR.resumeItems.filter(function (it) { return it && String(it.realId) !== idStr; })
      : [];
    window.LXR.resumeItems = remaining;
    var rawList = [];
    if (window.LXR.resumesById && typeof window.LXR.resumesById.forEach === 'function') {
      window.LXR.resumesById.forEach(function (r) { if (r) rawList.push(r); });
    }
    var primary = rawList.filter(function (r) { return r.is_primary; })[0] || rawList[0] || null;
    window.LXR.meProfile = primary ? mapMeProfile(primary) : null;
    window.LXR.resumesReady = true;
    emit('lxr:resumes', { items: remaining, profile: window.LXR.meProfile, deletedId: idStr });
  }

  function deleteResume(id) {
    return api('/api/resume/' + encodeURIComponent(id), { method: 'DELETE' }).then(function (response) {
      return response.json().then(function (payload) {
        pruneLocalResume(id);
        return payload;
      });
    });
  }

  /* ---------- 面试 SSE：/api/interview/chat 与 /api/interview/summary ---------- */

  // Reads one text/event-stream response and hands every parsed `data:` JSON
  // object to onEvent. Resolves when the stream closes. Malformed or partial
  // chunks are dropped instead of breaking the whole turn.
  function readSse(response, onEvent) {
    if (!response || !response.body || typeof response.body.getReader !== 'function') {
      return Promise.reject(new Error(bt('bridge.streamUnsupported')));
    }
    var reader = response.body.getReader();
    var decoder = new TextDecoder('utf-8');
    var buffer = '';

    function emitBlock(block) {
      var lines = block.split('\n');
      var data = [];
      for (var i = 0; i < lines.length; i += 1) {
        var line = lines[i];
        if (!line || line.charAt(0) === ':') continue;
        if (line.indexOf('data:') !== 0) continue;
        data.push(line.slice(5).replace(/^ /, ''));
      }
      if (!data.length) return;
      var raw = data.join('\n');
      if (!raw || raw === '[DONE]') return;
      var payload;
      try {
        payload = JSON.parse(raw);
      } catch (e) {
        return;
      }
      if (payload && typeof onEvent === 'function') onEvent(payload);
    }

    function pump() {
      return reader.read().then(function (result) {
        if (result.done) {
          if (buffer.trim()) emitBlock(buffer);
          return;
        }
        buffer += decoder.decode(result.value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        var at;
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          var block = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          emitBlock(block);
        }
        return pump();
      });
    }

    return pump();
  }

  // POSTs one interview payload and pumps the SSE events. Errors carry the
  // HTTP status plus the server's own `error` / `code` when present, so the
  // prototype can tell "只读代理 500" apart from a revision conflict.
  function ssePost(path, payload, onEvent, options) {
    var opts = options || {};

    function sendSse(accessToken, retried) {
      var headers = new Headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Liorvix-Locale': curLocale() });
      if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
      return fetch(apiUrl(path), {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payload || {}),
        credentials: 'same-origin',
        signal: opts.signal,
      }).then(function (response) {
        if (response.status === 401) {
          var current = readSession();
          if (!retried && current && current.refresh_token) {
            return refreshSession().then(function (nextToken) {
              if (nextToken) return sendSse(nextToken, true);
              removeSession();
              location.href = loginUrl();
              throw new Error(bt('bridge.sessionExpiredShort'));
            });
          }
          removeSession();
          location.href = loginUrl();
          throw new Error(bt('bridge.sessionExpiredShort'));
        }
        if (!response.ok) {
          return response.text().then(function (text) {
            var data = null;
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = null;
            }
            var message = (data && (data.error || data.message)) || 'HTTP ' + response.status + ' ' + path;
            var error = new Error(message);
            error.status = response.status;
            error.serverMessage = message;
            if (data && data.code) error.code = data.code;
            if (data && typeof data.revision === 'number') error.revision = data.revision;
            var retryAfter = Number(response.headers.get('Retry-After'));
            if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
            throw error;
          });
        }
        var type = response.headers.get('content-type') || '';
        if (type && type.indexOf('text/event-stream') < 0) {
          return response.text().then(function (text) {
            var data = null;
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = null;
            }
            var error = new Error((data && data.error) || bt('bridge.interviewNoStream'));
            error.status = response.status;
            if (data && data.code) error.code = data.code;
            if (data && typeof data.revision === 'number') error.revision = data.revision;
            throw error;
          });
        }
        return readSse(response, onEvent);
      });
    }

    return prepareAccessToken().then(function (accessToken) {
      return sendSse(accessToken, false);
    });
  }

  function interviewChat(payload, onEvent, options) {
    return ssePost('/api/interview/chat', Object.assign({ locale: curLocale() }, payload || {}), onEvent, options);
  }

  function interviewSummary(sessionId, language, onEvent, options) {
    return ssePost(
      '/api/interview/summary',
      { sessionId: Number(sessionId), language: language === 'en' ? 'en' : 'zh', locale: curLocale() },
      onEvent,
      options
    );
  }

  function interviewJobs(company) {
    var path = company
      ? '/api/interview/jobs?company=' + encodeURIComponent(String(company).trim())
      : '/api/interview/jobs';
    return api(path, { optionalAuth: true }).then(function (r) {
      return r.json();
    });
  }

  function interviewFavorites() {
    return api('/api/interview/favorites').then(function (r) {
      return r.json();
    });
  }

  function companyDna(name) {
    return api('/api/company-dna?name=' + encodeURIComponent(String(name || '').trim())).then(function (r) {
      return r.json();
    });
  }

  function interviewRealtimeTicket(sessionId, capability) {
    return api('/api/interview/realtime-ticket', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: Number(sessionId),
        capability: capability === 'tts' ? 'tts' : 'asr',
      }),
    }).then(function (r) {
      return r.json();
    });
  }

  function interviewTurnPlan(sessionId, revision, answer) {
    return api('/api/interview/turn-plan', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: Number(sessionId),
        revision: Number(revision || 0),
        answer: String(answer || ''),
      }),
    }).then(function (r) {
      return r.json();
    });
  }

  function interviewAsrFallback(payload) {
    return api('/api/interview/asr', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      return r.json();
    });
  }

  function interviewTtsFallback(payload) {
    return api('/api/interview/tts', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      return r.arrayBuffer();
    });
  }

  function interviewFeedback(payload) {
    return api('/api/interview/feedback', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      return r.json();
    });
  }

  function dashboardInterviews() {
    return api('/api/dashboard/interviews')
      .then(function (r) {
        return r.json();
      })
      .catch(function (err) {
        if (err && err.status === 404) {
          return api('/api/dashboard').then(function (r2) {
            return r2.json();
          });
        }
        throw err;
      });
  }

  function dashboardInterviewDetail(id) {
    return api('/api/dashboard/interviews/' + encodeURIComponent(String(id))).then(function (r) {
      return r.json();
    });
  }

  function recommendationContext(resumeId) {
    var qs = resumeId ? '?resumeId=' + encodeURIComponent(String(resumeId)) : '';
    return api('/api/jobs/recommendation-context' + qs)
      .then(function (response) {
        return response.json();
      });
  }

  function jobRecommendations(resumeId, options) {
    var params = new URLSearchParams();
    if (resumeId) params.set('resumeId', String(resumeId));
    if (options && options.refresh) params.set('refresh', '1');
    params.set('locale', curLocale());
    var qs = params.toString() ? '?' + params.toString() : '';
    var reqOpts = options && options.signal ? { signal: options.signal } : {};
    return api('/api/jobs/recommendations' + qs, reqOpts)
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) return data;
        var mapped = data.items
          .map(function (row) {
            var card = mapJob(row);
            if (!card) return null;
            card.rec = row.recommendation || null;
            return card;
          })
          .filter(Boolean);
        return {
          status: data.status || 'ready',
          items: mapped,
          meta: data.meta || {},
        };
      });
  }

  function waitForResume(id, onStatus) {
    var deadline = Date.now() + 120000;
    function poll() {
      return api('/api/resume')
        .then(function (response) {
          return response.json();
        })
        .then(function (data) {
          var list = data.resumes || [];
          var resume = list.filter(function (item) {
            return String(item.id) === String(id);
          })[0];
          if (!resume) throw new Error(bt('bridge.resumeNotFound'));
          var status = resume.processing_status || '';
          if (onStatus) onStatus(status);
          if (status === 'ready' || status === 'needs_confirmation') return resume;
          if (status === 'failed') throw new Error(resume.processing_error || bt('bridge.resumeParseFailed'));
          if (Date.now() > deadline) throw new Error(bt('bridge.resumeParseTimeout'));
          return new Promise(function (resolve) {
            setTimeout(resolve, 1500);
          }).then(poll);
        });
    }
    return poll();
  }

  function clearUserSlicesAsGuest() {
    if (typeof pendingFavoriteOps !== 'undefined' && pendingFavoriteOps) pendingFavoriteOps.clear();
    if (!window.LXR) return;
    window.LXR.profile = null;
    window.LXR.meProfile = null;
    window.LXR.credits = null;
    window.LXR.creditsReady = false;
    window.LXR.resumeItems = [];
    window.LXR.resumesById = new Map();
    window.LXR.resumesReady = false;
    window.LXR.favoriteIds = new Set();
    window.LXR.favoriteJobs = [];
    window.LXR.favoritesReady = true;
    refreshIndex();
    emit('lxr:profile', { profile: null });
    emit('lxr:credits', { error: true });
    emit('lxr:resumes', { items: [], profile: null });
    emit('lxr:favorites', { ids: [] });
  }

  function loadCredits() {
    if (shouldSkipGuestLocalDev()) {
      window.LXR.credits = null;
      window.LXR.creditsReady = false;
      emit('lxr:credits', { error: true });
      return Promise.resolve(null);
    }
    return api('/api/credits', { optionalAuth: true })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        if (shouldSkipGuestLocalDev()) return null;
        var data = payload && payload.data ? payload.data : payload;
        window.LXR.credits = data || null;
        window.LXR.creditsReady = true;
        emit('lxr:credits', { credits: window.LXR.credits });
        return data;
      })
      .catch(function (error) {
        if (!error || !error.unauthenticated) console.warn('[LXR] credits unavailable', error);
        window.LXR.credits = null;
        window.LXR.creditsReady = false;
        emit('lxr:credits', { error: true });
        return null;
      });
  }

  function syncProfileSnapshot(profile) {
    window.LXR.profile = profile || null;
    if (profile && window.LXR.authMe && window.LXR.authMe.user) {
      if (Object.prototype.hasOwnProperty.call(profile, 'displayName')) {
        window.LXR.authMe.user.displayName = profile.displayName || null;
      }
      if (Object.prototype.hasOwnProperty.call(profile, 'avatarUrl')) {
        window.LXR.authMe.user.avatarUrl = profile.avatarUrl || null;
      }
      if (Object.prototype.hasOwnProperty.call(profile, 'preferredRegion')) {
        window.LXR.authMe.user.preferredRegion = profile.preferredRegion || null;
      }
    }
    emit('lxr:profile', { profile: window.LXR.profile });
    return window.LXR.profile;
  }

  function loadProfile() {
    if (!readSession() && isExplicitlyLoggedOut()) {
      window.LXR.profile = null;
      emit('lxr:profile', { profile: null });
      return Promise.resolve(null);
    }
    return api('/api/account/profile', { optionalAuth: true })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var profile = payload && payload.data ? payload.data : payload;
        if (!readSession() && isLocalDevProfile(profile)) {
          window.LXR._localDevIgnored = true;
          clearUserSlicesAsGuest();
          return null;
        }
        window.LXR._localDevIgnored = false;
        return syncProfileSnapshot(profile);
      })
      .catch(function (error) {
        if (!error || !error.unauthenticated) console.warn('[LXR] profile unavailable', error);
        window.LXR.profile = null;
        emit('lxr:profile', { error: true });
        return null;
      });
  }

  function updateProfile(patch) {
    var body = Object.assign({ locale: curLocale() }, patch || {});
    return api('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var profile = payload && payload.data ? payload.data : payload;
        return syncProfileSnapshot(profile);
      });
  }

  function uploadAvatar(file) {
    var form = new FormData();
    form.append('file', file, (file && file.name) || 'avatar.webp');
    return api('/api/account/avatar', {
      method: 'POST',
      body: form,
    })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var profile = payload && payload.data ? payload.data : payload;
        return syncProfileSnapshot(profile);
      });
  }

  function deleteAvatar() {
    return api('/api/account/avatar', { method: 'DELETE' })
      .then(function (response) {
        return response.json();
      })
      .then(function (payload) {
        var profile = payload && payload.data ? payload.data : payload;
        return syncProfileSnapshot(profile);
      });
  }

  function loadResumes() {
    if (shouldSkipGuestLocalDev()) {
      window.LXR.resumeItems = [];
      window.LXR.meProfile = null;
      window.LXR.resumesReady = false;
      emit('lxr:resumes', { items: [], profile: null });
      return Promise.resolve([]);
    }
    return api('/api/resume', { optionalAuth: true })
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        if (shouldSkipGuestLocalDev()) return [];
        var resumes = data.resumes || [];
        var byId = new Map();
        resumes.forEach(function (resume) {
          if (resume && resume.id != null) byId.set(String(resume.id), resume);
        });
        var items = resumes.map(mapResume);
        var primary = resumes.filter(function (resume) { return resume.is_primary; })[0] || resumes[0];
        window.LXR.resumesById = byId;
        window.LXR.resumeItems = items;
        window.LXR.meProfile = primary ? mapMeProfile(primary) : null;
        window.LXR.resumesReady = true;
        emit('lxr:resumes', { items: items, profile: window.LXR.meProfile });
        return items;
      })
      .catch(function (error) {
        if (!error || !error.unauthenticated) console.warn('[LXR] resumes unavailable', error);
        window.LXR.resumeItems = [];
        window.LXR.resumesById = new Map();
        window.LXR.resumesReady = false;
        emit('lxr:resumes', { error: true });
        return [];
      });
  }

  // 收藏并发协调表：按 jobId 串行落库并合并快速连续点击，同时保护进行中的乐观态不被旧 GET /api/favorites 冲掉。
  var pendingFavoriteOps = new Map();

  function isLocalDevFavFallbackError(err) {
    if (!err) return false;
    var localDev = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    return err.status === 403 || err.status === 405 || err.status === 501 || (localDev && err.status === 500);
  }

  function resolveFavoriteCard(idStr, jobHint) {
    if (jobHint && typeof jobHint === 'object' && (jobHint.c || jobHint.company) && jobHint.title) {
      var co = String(jobHint.c || jobHint.company || '').trim();
      var title = String(jobHint.title || '').trim();
      if (co && title) {
        return Object.assign({}, jobHint, { id: idStr, c: co, title: title });
      }
    }
    var fromList = (window.LXR.jobs || []).find(function (j) { return j && String(j.id) === idStr; });
    if (fromList) return fromList;
    var cachedDetail = jobDetailCache.get(idStr);
    if (cachedDetail && cachedDetail.data && cachedDetail.data.company && cachedDetail.data.title) {
      var d = cachedDetail.data;
      return {
        id: idStr,
        c: String(d.company).trim(),
        i: String(d.company).trim().charAt(0).toUpperCase() || '?',
        title: String(d.title).trim(),
        city: String(d.region || '').trim(),
        level: '',
        ind: '',
        payText: String(d.salary_range || '').trim(),
        logo: String(d.logo_url || ''),
        logoFallback: String(d.logo_fallback_url || ''),
      };
    }
    return null;
  }

  function applyBridgeFavoriteState(idStr, on, jobHint, eventExtra) {
    if (!(window.LXR.favoriteIds instanceof Set)) window.LXR.favoriteIds = new Set();
    var list = Array.isArray(window.LXR.favoriteJobs) ? window.LXR.favoriteJobs.slice() : [];
    if (on) {
      window.LXR.favoriteIds.add(idStr);
      if (!list.some(function (j) { return j && String(j.id) === idStr; })) {
        var found = resolveFavoriteCard(idStr, jobHint);
        if (found) list.unshift(found);
      }
      window.LXR.favoriteJobs = list;
    } else {
      window.LXR.favoriteIds.delete(idStr);
      window.LXR.favoriteJobs = list.filter(function (j) { return j && String(j.id) !== idStr; });
    }
    refreshIndex();
    emit(
      'lxr:favorites',
      Object.assign({ ids: Array.from(window.LXR.favoriteIds), toggledId: idStr, on: Boolean(on) }, eventExtra || {})
    );
  }

  function loadFavorites() {
    if (shouldSkipGuestLocalDev()) {
      pendingFavoriteOps.clear();
      window.LXR.favoriteIds = new Set();
      window.LXR.favoriteJobs = [];
      window.LXR.favoritesReady = true;
      refreshIndex();
      emit('lxr:favorites', { ids: [] });
      return Promise.resolve(window.LXR.favoriteIds);
    }
    return api('/api/favorites', { optionalAuth: true })
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        if (shouldSkipGuestLocalDev()) return new Set();
        var prevById = new Map();
        (window.LXR.favoriteJobs || []).forEach(function (job) {
          if (job && job.id) prevById.set(String(job.id), job);
        });
        var ids = new Set(
          (data.favorites || []).map(function (favorite) {
            return String(favorite.job_id);
          })
        );
        var nextJobs;
        if (Array.isArray(data.jobs)) {
          nextJobs = data.jobs.map(mapJob).filter(Boolean);
        } else {
          (window.LXR.jobs || []).forEach(function (job) {
            if (job && job.id && !prevById.has(String(job.id))) prevById.set(String(job.id), job);
          });
          nextJobs = [];
          ids.forEach(function (id) {
            var hit = prevById.get(id);
            if (hit) nextJobs.push(hit);
          });
        }
        // 与进行中的乐观收藏操作合并，防止并发到达的旧 GET 快照把刚点的收藏闪回原状
        pendingFavoriteOps.forEach(function (entry, idStr) {
          if (entry.desired) {
            ids.add(idStr);
            if (!nextJobs.some(function (j) { return j && String(j.id) === idStr; })) {
              var keep = prevById.get(idStr) || resolveFavoriteCard(idStr, entry.jobHint);
              if (keep) nextJobs.unshift(keep);
            }
          } else {
            ids.delete(idStr);
            nextJobs = nextJobs.filter(function (j) { return j && String(j.id) !== idStr; });
          }
        });
        window.LXR.favoriteIds = ids;
        window.LXR.favoriteJobs = nextJobs;
        window.LXR.favoritesReady = true;
        refreshIndex();
        emit('lxr:favorites', { ids: Array.from(ids), count: window.LXR.favoriteJobs.length });
        return ids;
      })
      .catch(function (error) {
        if (!error || !error.unauthenticated) console.warn('[LXR] favorites unavailable', error);
        window.LXR.favoriteIds = window.LXR.favoriteIds || new Set();
        window.LXR.favoriteJobs = window.LXR.favoriteJobs || [];
        refreshIndex();
        emit('lxr:favorites', { error: true });
        return window.LXR.favoriteIds;
      });
  }

  function toggleFavorite(jobId, on, opts) {
    var idStr = String(jobId);
    var desired = Boolean(on);
    var jobHint = opts && opts.job ? opts.job : null;
    var skipBridgeRefresh = Boolean(opts && opts.skipBridgeRefresh);
    var entry = pendingFavoriteOps.get(idStr);
    if (!entry) {
      var prevJob = (window.LXR.favoriteJobs || []).find(function (j) { return j && String(j.id) === idStr; }) || null;
      entry = {
        desired: desired,
        confirmedOn: !desired,
        jobHint: jobHint,
        prevJob: prevJob,
        running: false,
        waiters: [],
      };
      pendingFavoriteOps.set(idStr, entry);
    } else {
      entry.desired = desired;
      if (jobHint) entry.jobHint = jobHint;
    }

    // 0ms 乐观更新 bridge 收藏状态，详情抽屉与列表卡片立即同步
    applyBridgeFavoriteState(idStr, desired, entry.jobHint, {
      optimistic: true,
      skipBridgeRefresh: skipBridgeRefresh,
    });

    return new Promise(function (resolve, reject) {
      entry.waiters.push({ resolve: resolve, reject: reject });
      if (entry.running) return;
      entry.running = true;

      function flushNext() {
        if (entry.desired === entry.confirmedOn) {
          var doneWaiters = entry.waiters.slice();
          entry.waiters = [];
          entry.running = false;
          pendingFavoriteOps.delete(idStr);
          doneWaiters.forEach(function (w) { w.resolve(true); });
          return;
        }

        var sendOn = entry.desired;
        var batchWaiters = entry.waiters.slice();
        entry.waiters = [];

        api('/api/favorites', {
          method: sendOn ? 'POST' : 'DELETE',
          body: JSON.stringify({ job_id: Number(jobId) }),
          keepalive: true,
        })
          .then(function (response) {
            return response.json().catch(function () { return {}; });
          })
          .then(function () {
            entry.confirmedOn = sendOn;
            if (entry.desired !== sendOn) {
              batchWaiters.forEach(function (w) { w.resolve(true); });
              flushNext();
              return;
            }
            entry.running = false;
            pendingFavoriteOps.delete(idStr);
            if (sendOn && !(window.LXR.favoriteJobs || []).some(function (j) { return j && String(j.id) === idStr; })) {
              loadFavorites();
            }
            batchWaiters.forEach(function (w) { w.resolve(true); });
          })
          .catch(function (err) {
            if (entry.desired !== sendOn) {
              batchWaiters.forEach(function (w) { w.resolve(false); });
              flushNext();
              return;
            }
            entry.running = false;
            pendingFavoriteOps.delete(idStr);
            if (!isLocalDevFavFallbackError(err)) {
              applyBridgeFavoriteState(idStr, entry.confirmedOn, entry.prevJob, {
                rollback: true,
              });
            }
            batchWaiters.forEach(function (w) { w.reject(err); });
          });
      }

      flushNext();
    });
  }

  /* ---------- 筛选条件对象 → 接口参数 ----------
     条件对象是一个普通对象，键与接口参数一一对应（docs/API-CONTRACT.md §2.1）：
       search / continents / countries / kinds / modes / bands / functions / directions
       / sponsorship / posted
     多值维度写成同名重复参数；值永远是服务端词表里的原值，这里不做任何翻译。 */
  var DIM_PARAM = {
    continents: 'continent',
    countries: 'country',
    states: 'state',
    kinds: 'kind',
    modes: 'mode',
    bands: 'band',
    functions: 'function',
    domains: 'domain',
    tracks: 'track',
    skills: 'skill',
    directions: 'direction',
  };
  var DIM_KEYS = Object.keys(DIM_PARAM);

  function cleanFilters(opts) {
    opts = opts || {};
    var sort = typeof opts.sort === 'string' ? opts.sort.trim().toLowerCase() : '';
    if (sort === 'relevance') sort = '';
    var salaryMin = Math.max(0, Number(opts.salaryMin) || 0);
    var salaryMax = Math.max(0, Number(opts.salaryMax) || 0);
    var filters = {
      search: String(opts.search || '').trim(),
      sponsorship: opts.sponsorship || '',
      posted: opts.posted || '',
      salaryMin: salaryMin,
      salaryMax: salaryMax,
      salaryIncludeEst: Boolean(opts.salaryIncludeEst),
      sort: sort,
    };
    DIM_KEYS.forEach(function (key) {
      filters[key] = (opts[key] || []).filter(function (value) {
        return typeof value === 'string' && value;
      });
    });
    return filters;
  }

  function hasServerFilters(filters) {
    return Boolean(
      filters.search ||
        filters.sponsorship ||
        filters.posted ||
        filters.salaryMin > 0 ||
        filters.salaryMax > 0 ||
        filters.sort ||
        DIM_KEYS.some(function (key) { return filters[key].length; })
    );
  }

  function jobParams(filters, offset) {
    var params = new URLSearchParams();
    params.set('limit', String(PAGE_SIZE));
    params.set('summary', '1');
    params.set('lite', '1');
    params.set('fold', '1');
    if (offset) params.set('offset', String(offset));
    if (filters.search) params.set('search', filters.search);
    DIM_KEYS.forEach(function (key) {
      filters[key].forEach(function (value) { params.append(DIM_PARAM[key], value); });
    });
    if (filters.sponsorship) params.set('sponsorship', filters.sponsorship);
    if (filters.posted) params.set('posted', filters.posted);
    if (filters.salaryMin > 0) params.set('salary_min', String(Math.round(filters.salaryMin * 1000)));
    if (filters.salaryMax > 0) params.set('salary_max', String(Math.round(filters.salaryMax * 1000)));
    if (filters.salaryIncludeEst && (filters.salaryMin > 0 || filters.salaryMax > 0 || filters.sort === 'salary')) {
      params.set('salary_include_est', '1');
    }
    if (filters.sort) params.set('sort', filters.sort);
    return params;
  }

  /* 当前生效的筛选条件：LXR.filters 是服务端返回时回写的快照，再补上关键词 */
  function currentFilters() {
    var filters = Object.assign({}, window.LXR.filters || {});
    filters.search = String(window.LXR.query || '').trim();
    return cleanFilters(filters);
  }

  /* ---------- 首包 SWR：命中缓存立即出内容，后台再取最新一页 ----------
     首包只缓存「无服务端筛选」的首页结果：带筛选的数据换个条件就不成立，不能复用。
     缓存 10 分钟过期即整条丢弃——过期后照常请求，不拿旧数据冒充新数据。
     缓存里同时留一份 logo 行，刷新后用缓存首屏时公司 logo 不丢。 */
  /* v2：岗位行换成服务端词表字段（cc / dir / kind / mode）后，v1 缓存的行是旧结构，直接作废 */
  var JOB_CACHE_KEY = 'lxr.jobs.cache.v2';
  var JOB_CACHE_TTL = 10 * 60 * 1000;

  function readJobsCache() {
    try {
      var raw = localStorage.getItem(JOB_CACHE_KEY);
      if (!raw) return null;
      var cached = JSON.parse(raw);
      if (!cached || cached.v !== 2 || !Array.isArray(cached.jobs) || !cached.jobs.length) return null;
      if (!cached.at || Date.now() - cached.at > JOB_CACHE_TTL) return null;
      return cached;
    } catch (e) {
      return null;
    }
  }

  function logoRowsOf(payloadJobs) {
    return (payloadJobs || []).map(function (row) {
      var company = (row && row.card_v2 && row.card_v2.company) || {};
      return {
        id: row.id,
        logo_url: row.logo_url || '',
        logo_fallback_url: row.logo_fallback_url || '',
        card_v2: {
          company: { logoUrl: company.logoUrl || '', logoFallbackUrl: company.logoFallbackUrl || '' },
        },
      };
    });
  }

  function writeJobsCache(jobs, total, pagination, payloadJobs) {
    if (!Array.isArray(jobs) || !jobs.length) return;
    try {
      localStorage.setItem(
        JOB_CACHE_KEY,
        JSON.stringify({
          v: 2,
          at: Date.now(),
          jobs: jobs,
          total: total,
          pagination: pagination || null,
          logos: logoRowsOf(payloadJobs),
        })
      );
    } catch (e) {
      /* 配额满 / 隐私模式：缓存不是功能依赖，静默放弃 */
    }
  }

  /* 在 app.js 解析前把缓存写进 LXR：app.js 读到的是「已有数据」，首屏直接出内容、
     不会先闪骨架；`cacheHit` 也留给测试与排障辨认这条路径。 */
  function tryWarmJobs() {
    var cached = readJobsCache();
    if (!cached) return false;
    window.LXR_JOBS = cached.jobs;
    window.LXR.jobs = cached.jobs;
    window.LXR.jobsOffset = 0;
    window.LXR.total = cached.total;
    window.LXR.pagination = cached.pagination || null;
    window.LXR.raw = { jobs: cached.logos || [] };
    window.LXR.jobsReady = true;
    window.LXR.jobsError = null;
    window.LXR.cacheHit = true;
    refreshIndex();
    return true;
  }

  var activeQueryController = null;
  var QUERY_CACHE_TTL = 90 * 1000;
  var QUERY_CACHE_MAX = 24;
  var queryJobsCache = new Map();

  function clearQueryJobsCache() {
    queryJobsCache.clear();
  }

  function applyQueryJobsResult(data, filters) {
    var jobs = (data.jobs || []).map(mapJob).filter(Boolean);
    var filtered = hasServerFilters(filters);
    if (!jobs.length && !filtered) throw new Error(bt('bridge.jobsEmpty'));
    window.LRX_JOBS = jobs;
    window.LXR.jobs = jobs;
    window.LXR.jobsOffset = 0;
    window.LXR.raw = data;
    window.LXR.pagination = data.pagination || null;
    window.LXR.total = data.pagination ? data.pagination.total : jobs.length;
    window.LXR.totalUnknown = Boolean(data.pagination && data.pagination.total_is_unknown);
    window.LXR.query = filters.search;
    window.LXR.filters = filters;
    window.LXR.serverActive = Boolean(filtered);
    refreshIndex();
    /* 只有「无筛选首页」进缓存：带条件的列表换个条件就不成立 */
    if (!filtered) writeJobsCache(jobs, window.LXR.total, window.LXR.pagination, data.jobs);
    return { jobs: jobs, total: window.LXR.total };
  }

  function setQueryJobsCache(cacheKey, data) {
    if (queryJobsCache.size >= QUERY_CACHE_MAX && !queryJobsCache.has(cacheKey)) {
      var oldest = queryJobsCache.keys().next().value;
      if (oldest !== undefined) queryJobsCache.delete(oldest);
    }
    queryJobsCache.set(cacheKey, { at: Date.now(), data: data });
  }

  function queryJobs(opts) {
    /* 先清洗再发请求：调用方只传自己关心的维度（LXR.filterJobs({kinds:['实习']})），
       少传的键在这里补成空数组，jobParams 才能安全遍历。 */
    if (activeQueryController && typeof activeQueryController.abort === 'function') {
      try { activeQueryController.abort(); } catch (e) {}
    }
    var bypassCache = Boolean(opts && opts._bypassCache);
    var filters = cleanFilters(opts);
    var params = jobParams(filters, 0);
    var cacheKey = params.toString();
    if (!bypassCache) {
      var hit = queryJobsCache.get(cacheKey);
      if (hit && Date.now() - hit.at < QUERY_CACHE_TTL) {
        activeQueryController = null;
        return Promise.resolve(applyQueryJobsResult(hit.data, filters));
      }
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeQueryController = controller;
    var reqOpts = controller ? { signal: controller.signal } : {};
    var done = function () {
      if (activeQueryController === controller) activeQueryController = null;
    };
    return api('/api/jobs?' + cacheKey, reqOpts)
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        done();
        var result = applyQueryJobsResult(data, filters);
        setQueryJobsCache(cacheKey, data);
        return result;
      }, function (err) {
        done();
        throw err;
      });
  }

  /* 直接跳页：单次按 offset=(page-1)*per 请求服务端窗口，不再从第 1 页起逐批 loadMore。 */
  function applyPageJobsResult(data, filters, offset) {
    var jobs = (data.jobs || []).map(mapJob).filter(Boolean);
    var p = data.pagination || null;
    var serverTotal = p && typeof p.total === 'number' ? p.total : null;
    var nextTotal = serverTotal !== null && (serverTotal > 0 || offset === 0 || jobs.length > 0)
      ? serverTotal
      : (window.LXR.total || jobs.length);
    window.LRX_JOBS = jobs;
    window.LXR.jobs = jobs;
    window.LXR.jobsOffset = offset;
    window.LXR.raw = data;
    window.LXR.pagination = p ? Object.assign({}, p, { offset: offset, total: nextTotal }) : {
      offset: offset,
      limit: PAGE_SIZE,
      returned: jobs.length,
      total: nextTotal,
      has_more: false,
    };
    window.LXR.total = nextTotal;
    window.LXR.totalUnknown = Boolean(p && p.total_is_unknown);
    window.LXR.query = filters.search;
    window.LXR.filters = filters;
    refreshIndex();
    return {
      jobs: jobs,
      offset: offset,
      returned: jobs.length,
      total: window.LXR.total,
      hasMore: Boolean(window.LXR.pagination && window.LXR.pagination.has_more),
    };
  }

  function fetchPage(page, per) {
    var safePage = Math.max(1, Math.floor(Number(page) || 1));
    var pageSize = Math.max(1, Math.floor(Number(per) || 20));
    var offset = (safePage - 1) * pageSize;
    if (activeQueryController && typeof activeQueryController.abort === 'function') {
      try { activeQueryController.abort(); } catch (e) {}
    }
    var filters = currentFilters();
    var params = jobParams(filters, offset);
    var cacheKey = params.toString();
    var hit = queryJobsCache.get(cacheKey);
    if (hit && Date.now() - hit.at < QUERY_CACHE_TTL) {
      activeQueryController = null;
      return Promise.resolve(applyPageJobsResult(hit.data, filters, offset));
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeQueryController = controller;
    var reqOpts = controller ? { signal: controller.signal } : {};
    var done = function () {
      if (activeQueryController === controller) activeQueryController = null;
    };
    return api('/api/jobs?' + cacheKey, reqOpts)
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        done();
        var result = applyPageJobsResult(data, filters, offset);
        if (result.jobs.length > 0) setQueryJobsCache(cacheKey, data);
        return result;
      }, function (err) {
        done();
        throw err;
      });
  }

  /* 同一个页面只允许一个「加载更多」在飞：首屏后的静默预取和用户点按钮
     可能同一时刻发生，重复请求会白白多等一轮。 */
  var loadMorePending = null;

  function loadMore() {
    if (loadMorePending) return loadMorePending;
    var current = window.LXR.jobs || [];
    var baseOffset = Number.isFinite(window.LXR.jobsOffset) ? Math.max(0, window.LXR.jobsOffset) : 0;
    var total = window.LXR.total || 0;
    if (current.length > 0 && !window.LXR.totalUnknown && baseOffset + current.length >= total) {
      return Promise.resolve({ added: 0, total: total });
    }
    var activeFilters = currentFilters();
    var params = jobParams(activeFilters, baseOffset + current.length);
    var pending = api('/api/jobs?' + params.toString())
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        var incoming = (data.jobs || []).map(mapJob).filter(Boolean);
        var seen = new Set(current.map(function (job) { return job.id; }));
        var added = incoming.filter(function (job) {
          if (seen.has(job.id)) return false;
          seen.add(job.id);
          return true;
        });
        Array.prototype.push.apply(current, added);
        if (data.pagination) {
          window.LXR.pagination = data.pagination;
          window.LXR.total = data.pagination.total;
          window.LXR.totalUnknown = Boolean(data.pagination.total_is_unknown);
        }
        if (incoming.length < PAGE_SIZE && !window.LXR.totalUnknown) {
          window.LXR.total = baseOffset + current.length;
        }
        refreshIndex();
        return { added: added.length, total: window.LXR.total };
      });
    loadMorePending = pending;
    var clear = function () {
      if (loadMorePending === pending) loadMorePending = null;
    };
    pending.then(clear, clear);
    return pending;
  }

  /* 强制刷新：重试按钮 /「筛选失败重试」用。忽略缓存，按当前筛选条件重新请求。 */
  function refreshJobs() {
    clearQueryJobsCache();
    var filters = currentFilters();
    filters._bypassCache = true;
    return queryJobs(filters);
  }

  /* ---------- 今日新增：全库口径，独立于岗位列表 ----------
     `/api/jobs/stats` 的 today 是服务端按 Asia/Shanghai 自然日对全库在招岗位做的
     精确计数。它不接收任何搜索/筛选参数，也不进入岗位 SWR 缓存；列表怎么翻、
     怎么筛，顶栏都只看这一份真实值。请求失败保留上次真实值或显示「—」，绝不
     回退到当前已加载列表的条数。 */
  var jobStatsPromise = null;
  var jobStatsMidnightTimer = 0;
  var JOB_STATS_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;

  function shanghaiDateKey(ms) {
    return new Date(ms + JOB_STATS_UTC_OFFSET_MS).toISOString().slice(0, 10);
  }

  function scheduleJobStatsRefresh() {
    if (jobStatsMidnightTimer || typeof setTimeout !== 'function') return;
    var now = Date.now();
    var shifted = new Date(now + JOB_STATS_UTC_OFFSET_MS);
    var nextMidnightUtc =
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) -
      JOB_STATS_UTC_OFFSET_MS;
    var delay = Math.max(1000, nextMidnightUtc - now + 1000);
    jobStatsMidnightTimer = setTimeout(function () {
      jobStatsMidnightTimer = 0;
      loadJobStats();
    }, delay);
  }

  function normalizeJobStats(data) {
    if (
      !data ||
      typeof data.today !== 'number' ||
      !Number.isSafeInteger(data.today) ||
      data.today < 0 ||
      typeof data.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      typeof data.timeZone !== 'string' ||
      data.timeZone !== 'Asia/Shanghai' ||
      data.todayExact !== true
    ) {
      throw new Error(bt('bridge.statsBadFormat'));
    }
    return { today: data.today, date: data.date, timeZone: data.timeZone };
  }

  function loadJobStats(force) {
    if (jobStatsPromise && !force) return jobStatsPromise;
    var request = api('/api/jobs/stats', { optionalAuth: true, cache: 'no-store' })
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        var stats = normalizeJobStats(data);
        window.LXR.jobStats = stats;
        window.LXR.jobStatsError = null;
        scheduleJobStatsRefresh();
        emit('lxr:jobstats', stats);
        return stats;
      })
      .catch(function (err) {
        var message = err && err.message ? err.message : bt('bridge.statsUnavailable');
        window.LXR.jobStatsError = message;
        emit('lxr:jobstats', { error: true, message: message });
        return null;
      });
    jobStatsPromise = request;
    request.then(function () {
      if (jobStatsPromise === request) jobStatsPromise = null;
    });
    return request;
  }

  function refreshStaleJobStats() {
    var stats = window.LXR && window.LXR.jobStats;
    if (!stats || stats.date !== shanghaiDateKey(Date.now())) loadJobStats();
  }

  /* ---------- 筛选词表与计数：服务端三份来源，各一次请求 ----------
     GET /api/jobs/filters  → 洲 + 国家（ISO 码、英文名、所属洲、在招数）
     GET /api/jobs/facets   → 用工类型 / 工作方式 / 经验 / 职能 / Sponsor 的在招数
     GET /api/configs       → 方向词表（direction 的全部取值，没有计数）
     都是全库口径、不随当前筛选变化；内存 + sessionStorage 缓存 5 分钟。哪一份失败只让对应维度
     没有选项或计数（geo / counts 为 false、dir 为空），不影响岗位列表本身。 */
  var VOCAB_TTL = 5 * 60 * 1000;
  var VOCAB_STORAGE_KEY = 'lxr.vocab.cache.v3';
  var vocabCache = null;
  var vocabPending = null;

  function readVocabStorage() {
    try {
      var raw = sessionStorage.getItem(VOCAB_STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.at || !parsed.data || Date.now() - parsed.at > VOCAB_TTL) return null;
      if (!parsed.data.geo && !parsed.data.counts) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeVocabStorage(entry) {
    try {
      if (entry && entry.data && (entry.data.geo || entry.data.counts)) {
        sessionStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(entry));
      }
    } catch (e) {}
  }

  function getJson(path) {
    return api(path).then(function (response) {
      return response.json();
    });
  }

  function vocabOption(value, jobs) {
    return { v: String(value), jobs: typeof jobs === 'number' ? jobs : null };
  }

  function jobVocab() {
    if (vocabCache && Date.now() - vocabCache.at < VOCAB_TTL) return Promise.resolve(vocabCache.data);
    var stored = readVocabStorage();
    if (stored) {
      vocabCache = stored;
      return Promise.resolve(stored.data);
    }
    if (vocabPending) return vocabPending;
    vocabPending = Promise.all([
      getJson('/api/jobs/filters').catch(function () { return null; }),
      getJson('/api/jobs/facets').catch(function () { return null; }),
      getJson('/api/configs').catch(function () { return null; }),
    ])
      .then(function (results) {
        var geo = results[0];
        var facets = results[1];
        var configs = results[2];
        var dims = (facets && facets.dimensions) || {};
        function facetList(name) {
          return (Array.isArray(dims[name]) ? dims[name] : []).map(function (row) {
            return vocabOption(row && row.value, row && row.jobs);
          });
        }
        function normalizeContinentVal(raw) {
          return String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        }
        var countryByCode = Object.create(null);
        var dedupedCountries = [];
        (geo && Array.isArray(geo.countries) ? geo.countries : []).forEach(function (row) {
          var code = countryCode(row && row.code);
          if (!code) return;
          var cont = normalizeContinentVal(row && row.continent);
          var jobs = Number(row && row.jobs) || 0;
          var existing = countryByCode[code];
          if (existing) {
            existing.jobs += jobs;
            if (!existing.continent && cont) existing.continent = cont;
            if (!existing.name && row && row.name) existing.name = String(row.name);
          } else {
            var item = {
              v: code,
              name: String((row && row.name) || ''),
              continent: cont,
              jobs: jobs,
            };
            countryByCode[code] = item;
            dedupedCountries.push(item);
          }
        });
        var continentByVal = Object.create(null);
        var dedupedContinents = [];
        (geo && Array.isArray(geo.continents) ? geo.continents : []).forEach(function (row) {
          var v = normalizeContinentVal(row && row.value);
          if (!v) return;
          var jobs = Number(row && row.jobs) || 0;
          var countriesCount = Number(row && row.countries) || 0;
          var existing = continentByVal[v];
          if (existing) {
            existing.jobs += jobs;
            existing.countries += countriesCount;
          } else {
            var item = { v: v, jobs: jobs, countries: countriesCount };
            continentByVal[v] = item;
            dedupedContinents.push(item);
          }
        });
        var data = {
          geo: Boolean(geo && !geo.unavailable),
          counts: Boolean(facets && facets.dimensions && !facets.unavailable),
          total: geo && typeof geo.total === 'number' ? geo.total : 0,
          continent: dedupedContinents,
          country: dedupedCountries,
          subdivision: (geo && Array.isArray(geo.subdivisions) ? geo.subdivisions : []).map(function (row) {
            var country = countryCode(row && row.country);
            var token = String((row && row.token) || '').trim().toLowerCase();
            if (!country || !token) return null;
            return {
              v: country + ':' + token,
              country: country,
              token: token,
              name: String((row && row.name) || token),
              jobs: null,
            };
          }).filter(Boolean),
          kind: facetList('employment_kind'),
          mode: facetList('workplace_mode'),
          band: facetList('experience_band'),
          func: facetList('job_function'),
          specialtyDomain: facetList('specialty_domain'),
          specialtyTrack: facetList('specialty_track'),
          sponsor: facetList('sponsorship'),
          dir: configs && configs.configs && Array.isArray(configs.configs.direction)
            ? configs.configs.direction.map(function (row) { return vocabOption(row.config_value, null); })
            : [],
        };
        vocabCache = { at: Date.now(), data: data };
        writeVocabStorage(vocabCache);
        vocabPending = null;
        return data;
      })
      .catch(function (error) {
        vocabPending = null;
        throw error;
      });
    return vocabPending;
  }

  function loadJobs(query) {
    return queryJobs({ search: query || '' });
  }

  function searchJobs(query) {
    var filters = currentFilters();
    filters.search = String(query || '').trim();
    return queryJobs(filters);
  }

  var companyHubCache = new Map();
  var COMPANY_HUB_TTL = 120000;

  function companyHub(name, opts) {
    var clean = String(name || '').trim();
    if (!clean) return Promise.reject(new Error('Missing company name'));
    var cacheKey = clean.toLowerCase();
    var hit = companyHubCache.get(cacheKey);
    if (hit && Date.now() - hit.at < COMPANY_HUB_TTL) {
      return Promise.resolve(hit.data);
    }
    var reqOpts = (opts && opts.signal) ? { signal: opts.signal } : {};
    return api('/api/jobs/company?name=' + encodeURIComponent(clean), reqOpts)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (companyHubCache.size >= 100) {
          var oldest = companyHubCache.keys().next().value;
          if (oldest !== undefined) companyHubCache.delete(oldest);
        }
        companyHubCache.set(cacheKey, { at: Date.now(), data: data });
        return data;
      });
  }

  function companyJobs(name, opts) {
    var clean = String(name || '').trim();
    if (!clean) return Promise.resolve({ jobs: [], total: 0, hasMore: false });
    var o = opts || {};
    var limit = Math.max(1, Math.min(Number(o.limit) || PAGE_SIZE, 50));
    var page = Math.max(1, Math.floor(Number(o.page) || 1));
    var offset = (page - 1) * limit;
    var params = new URLSearchParams();
    params.set('company_exact', clean);
    params.set('summary', '1');
    params.set('lite', '1');
    params.set('fold', '1');
    params.set('limit', String(limit));
    if (offset) params.set('offset', String(offset));
    if (o.search) params.set('search', String(o.search).trim());
    if (o.country) params.append('country', String(o.country).trim());
    if (o.kind) params.append('kind', String(o.kind).trim());
    if (o.mode) params.append('mode', String(o.mode).trim());
    if (o.sort) params.set('sort', String(o.sort).trim());
    var reqOpts = o.signal ? { signal: o.signal } : {};
    return api('/api/jobs?' + params.toString(), reqOpts)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var mapped = (data.jobs || []).map(mapJob).filter(Boolean);
        mapped.forEach(function (j) {
          if (j && j.id && window.LXR && window.LXR.idByKey) {
            window.LXR.idByKey.set(j.c + '|' + j.title, j.id);
          }
        });
        var p = data.pagination || {};
        return {
          jobs: mapped,
          total: typeof p.total === 'number' ? p.total : mapped.length,
          hasMore: Boolean(p.has_more),
        };
      });
  }

  function suggestJobs(query) {
    var q = String(query || '').trim();
    var path = '/api/jobs/suggest' + (q ? '?q=' + encodeURIComponent(q) : '');
    return fetch(apiUrl(path), {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Liorvix-Locale': curLocale() },
    }).then(function (res) {
      if (!res.ok) return { query: q, companies: [], cities: [], roles: [] };
      return res.json();
    });
  }

  function markAppReady() {
    appLoaded = true;
    window.LXR.appReady = true;
    // A fast jobs failure may already have painted the error overlay; never
    // let app initialization erase that error.
    if (!window.LXR.jobsError) hideOverlay();
    emit('lxr:app', { ready: true });
  }

  function loadApp() {
    if (appLoaded) return;
    if ((window.LXR && window.LXR._moduleEntry) || document.querySelector('script[type="module"][src*="main.js"]')) {
      appLoaded = true;
      if (!window.LXR.jobsError) hideOverlay();
      return;
    }
    appLoaded = true;
    // Never block the shell on data: the static HTML already contains the
    // navigation + view chrome, and app.js paints its skeleton immediately.
    hideOverlay();
    var script = document.createElement('script');
    script.src = '/app.js';
    script.onload = markAppReady;
    script.onerror = function () {
      fail(new Error(bt('bridge.appLoadFail')));
    };
    document.body.appendChild(script);
  }

  function provisionalAuthMeFromSession(session) {
    var u = session && session.user ? session.user : null;
    if (!u || !u.id) return null;
    var meta = u.user_metadata || {};
    var name = meta.username || meta.full_name || (u.email ? String(u.email).split('@')[0] : null);
    return {
      authenticated: true,
      provisional: true,
      user: {
        id: u.id,
        email: u.email || null,
        displayName: name || null,
        avatarUrl: meta.avatar_url || null,
        preferredRegion: null,
      },
      hasResume: Array.isArray(window.LXR && window.LXR.resumeItems) && window.LXR.resumeItems.length > 0,
      onboardingCompleted: true,
    };
  }

  function loadAuthMe(explicitToken) {
    var getToken = explicitToken !== undefined ? Promise.resolve(explicitToken) : prepareAccessToken();
    return getToken.then(function (accessToken) {
      var headers = new Headers({ 'X-Liorvix-Locale': curLocale() });
      if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
      return fetch(apiUrl('/api/auth/me'), {
        headers: headers,
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(function (response) {
          if (!response.ok) return null;
          return response.json().catch(function () {
            return null;
          });
        })
        .then(function (data) {
          if (!data || typeof data.authenticated !== 'boolean') return null;
          window.LXR.authMe = data;
          return data;
        })
        .catch(function () {
          return null;
        });
    });
  }

  function postAuthJson(path, body) {
    return fetch(apiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Liorvix-Locale': curLocale() },
      credentials: 'same-origin',
      body: JSON.stringify(Object.assign({ locale: curLocale() }, body || {})),
    }).then(function (response) {
      return response.json().catch(function () {
        return {};
      }).then(function (data) {
        return { ok: response.ok, status: response.status, data: data || {} };
      });
    });
  }

  function sendOtp(email, captchaToken) {
    return postAuthJson('/api/auth/otp', { email: email, captchaToken: captchaToken || null });
  }

  function verifyOtp(email, otpToken) {
    return postAuthJson('/api/auth/otp/verify', { email: email, token: otpToken }).then(function (res) {
      if (res.ok && res.data && res.data.session) {
        ensureSessionIsolation(res.data.session);
        writeSession(res.data.session);
        window.LXR._localDevIgnored = false;
        emit('lxr:auth', { signedIn: true, session: res.data.session });
      }
      return res;
    });
  }

  function startOAuth(provider, nextPath) {
    return loadAuthConfig().then(function (cfg) {
      if (!cfg || !cfg.url || !cfg.anonKey) {
        return { ok: false, error: bt('bridge.oauthUnavailable') };
      }
      var backTarget = nextPath || (location.pathname + location.search + location.hash);
      var callbackUrl = location.origin + '/auth/callback?next=' + encodeURIComponent(backTarget);
      location.href =
        String(cfg.url).replace(/\/+$/, '') +
        '/auth/v1/authorize?provider=' +
        encodeURIComponent(provider) +
        '&redirect_to=' +
        encodeURIComponent(callbackUrl);
      return { ok: true };
    });
  }

  function reloadUserData() {
    clearQueryJobsCache();
    window.LXR._localDevIgnored = false;
    return Promise.all([
      loadAuthMe(),
      loadFavorites(),
      loadProfile(),
      loadCredits(),
      loadResumes(),
      loadJobStats(true),
    ]).then(function () {
      window.LXR.bootstrap = bootstrapPayload();
      emit('lxr:auth', { signedIn: true });
      emit('lxr:bootstrap', window.LXR.bootstrap);
      return window.LXR.bootstrap;
    });
  }

  // Snapshot handed to app.js on `lxr:bootstrap`. The same values stay on
  // window.LXR, so a late listener can rebuild state from LXR alone.
  function bootstrapPayload() {
    return {
      at: Date.now(),
      authMe: window.LXR.authMe,
      jobs: window.LXR.jobs,
      jobsReady: window.LXR.jobsReady === true,
      jobsError: window.LXR.jobsError || null,
      total: window.LXR.total,
      favoritesReady: window.LXR.favoritesReady === true,
      favoriteIds: Array.from(window.LXR.favoriteIds || []),
      profile: window.LXR.profile,
      credits: window.LXR.credits,
      creditsReady: window.LXR.creditsReady === true,
      resumeItems: window.LXR.resumeItems,
      meProfile: window.LXR.meProfile,
      resumesReady: window.LXR.resumesReady === true,
    };
  }

  var initialJobsPromise = null;

  function startJobsFetch(hadWarm) {
    if (initialJobsPromise) return initialJobsPromise;
    initialJobsPromise = loadJobs('')
      .then(function (result) {
        window.LXR.jobsReady = true;
        window.LXR.jobsError = null;
        window.LXR.cacheHit = false;
        hideOverlay();
        emit('lxr:jobs', { jobs: window.LXR.jobs, total: window.LXR.total });
        return result;
      })
      .catch(function (error) {
        window.LXR.jobsReady = false;
        window.LXR.jobsError = error;
        if (hadWarm) {
          /* 有缓存内容时后台刷新失败不弹错误、不清空列表：
             继续展示上一次真实结果，把失败留给下一次重试。 */
          emit('lxr:jobs', {
            error: true,
            stale: true,
            message: error && error.message ? error.message : bt('bridge.jobsRefreshFail'),
          });
          return null;
        }
        emit('lxr:jobs', { error: true, message: error && error.message ? error.message : bt('bridge.jobsLoadFail') });
        throw error;
      });
    return initialJobsPromise;
  }

  // Jobs gate the list. Favorites / profile / credits / resumes load in
  // parallel and only refresh their own slice when they land.
  function startData(hadWarm) {
    var jobs = startJobsFetch(hadWarm);

    var rest;
    var existingSession = readSession();
    if (isExplicitlyLoggedOut() && !existingSession) {
      window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
      clearUserSlicesAsGuest();
      rest = Promise.resolve([]);
    } else if (existingSession && existingSession.access_token) {
      // 有本地会话时先用单飞锁准备有效 token，再让 auth/me 与用户数据/统计并行拉取，
      // 消除串行 RTT 瀑布与 loadJobStats 抢跑 401 竞态。
      rest = prepareAccessToken().then(function (activeToken) {
        if (!activeToken) {
          if (lastRefreshRejected) {
            removeSession();
            clearUserState();
            window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
            clearUserSlicesAsGuest();
            emit('lxr:auth', { signedIn: false });
            return [];
          }
          // 刷新因瞬时网络/5xx 暂不可用：保留本地 session，不踢出登录。
          var fallbackMe = provisionalAuthMeFromSession(readSession());
          if (fallbackMe) window.LXR.authMe = fallbackMe;
          return [];
        }
        var mePromise = loadAuthMe(activeToken);
        var slicesPromise = Promise.all([
          loadFavorites(),
          loadProfile(),
          loadCredits(),
          loadResumes(),
          loadJobStats(),
        ]);
        return mePromise.then(function (me) {
          if (me && me.authenticated === true) {
            return slicesPromise;
          }
          if (me === null) {
            // /api/auth/me 返回 503/502/超时：上游抖动不删 session，保住登录态。
            var curSess = readSession();
            if (curSess && !window.LXR.authMe) {
              window.LXR.authMe = provisionalAuthMeFromSession(curSess);
            }
            return slicesPromise;
          }
          // 服务端明确返回 authenticated: false → 再试一次刷新（处理服务端撤销或时钟偏差）
          var staleSession = readSession();
          if (staleSession && staleSession.refresh_token) {
            return refreshSession().then(function (nextToken) {
              if (nextToken) {
                return loadAuthMe(nextToken).then(function (refreshedMe) {
                  if (refreshedMe && refreshedMe.authenticated === true) {
                    return Promise.all([loadFavorites(), loadProfile(), loadCredits(), loadResumes(), loadJobStats(true)]);
                  }
                  if (refreshedMe === null) {
                    var keepSess = readSession();
                    if (keepSess) window.LXR.authMe = provisionalAuthMeFromSession(keepSess);
                    return [];
                  }
                  removeSession();
                  clearUserState();
                  window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
                  clearUserSlicesAsGuest();
                  emit('lxr:auth', { signedIn: false });
                  return [];
                });
              }
              if (!lastRefreshRejected && readSession()) {
                var keepSess2 = readSession();
                if (keepSess2) window.LXR.authMe = provisionalAuthMeFromSession(keepSess2);
                return [];
              }
              removeSession();
              clearUserState();
              window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
              clearUserSlicesAsGuest();
              emit('lxr:auth', { signedIn: false });
              return [];
            });
          }
          if (staleSession) {
            removeSession();
            clearUserState();
            emit('lxr:auth', { signedIn: false });
          }
          clearUserSlicesAsGuest();
          return [];
        });
      });
    } else {
      rest = loadAuthMe(null).then(function (me) {
        if (me && me.authenticated === true) {
          return Promise.all([loadFavorites(), loadProfile(), loadCredits(), loadResumes(), loadJobStats()]);
        }
        if (!me || typeof me.authenticated !== 'boolean') {
          window.LXR.authMe = { authenticated: false, user: null, hasResume: false, onboardingCompleted: false };
        }
        clearUserSlicesAsGuest();
        return [];
      });
    }

    return Promise.all([jobs, rest])
      .then(function () {
        window.LXR.bootstrap = bootstrapPayload();
        emit('lxr:bootstrap', window.LXR.bootstrap);
      })
      .catch(function (error) {
        window.LXR.bootstrap = bootstrapPayload();
        emit('lxr:bootstrap', window.LXR.bootstrap);
        fail(error);
      });
  }

  function retryBoot() {
    initialJobsPromise = null;
    showOverlay(bt('bridge.loadingJobs'));
    if (!appLoaded) loadApp();
    startData();
  }

  function boot(warm) {
    var session = readSession();
    if (session) {
      setLoggedOut(false);
      ensureSessionIsolation(session);
    } else {
      try {
        if (localStorage.getItem(OWNER_KEY)) clearUserState();
      } catch (e) {}
    }
    /* 先试缓存：命中时入口脚本读到的是「已有数据」，首屏直接出内容、不闪骨架。 */
    if (warm === undefined) warm = tryWarmJobs();
    loadApp();
    startData(warm);
  }

  window.LXR = {
    api: api,
    token: token,
    readSession: readSession,
    isSignedIn: function () {
      if (window.LXR && window.LXR.authMe && typeof window.LXR.authMe.authenticated === 'boolean') {
        return window.LXR.authMe.authenticated === true;
      }
      return Boolean(readSession());
    },
    authMe: null,
    loadAuthConfig: loadAuthConfig,
    sendOtp: sendOtp,
    verifyOtp: verifyOtp,
    startOAuth: startOAuth,
    reloadUserData: reloadUserData,
    refreshSession: refreshSession,
    signOut: signOut,
    loginUrl: loginUrl,
    clearUserState: clearUserState,
    mapJob: mapJob,
    jobDetail: jobDetail,
    clearJobDetailCache: clearJobDetailCache,
    searchJobs: searchJobs,
    suggestJobs: suggestJobs,
    companyHub: companyHub,
    companyJobs: companyJobs,
    filterJobs: queryJobs,
    fetchPage: fetchPage,
    loadMore: loadMore,
    refreshJobs: refreshJobs,
    vocab: jobVocab,
    toggleFavorite: toggleFavorite,
    favorites: loadFavorites,
    resumes: loadResumes,
    uploadResume: uploadResume,
    waitForResume: waitForResume,
    confirmResumeSegmentation: confirmResumeSegmentation,
    setActiveResume: setActiveResume,
    reparseResume: reparseResume,
    deleteResume: deleteResume,
    optimizeResume: optimizeResume,
    diagnoseAts: diagnoseAts,
    exportOptimization: exportOptimization,
    optimizeJobOptions: optimizeJobOptions,
    searchJobJd: searchJobJd,
    scoreOptimization: scoreOptimization,
    saveOptimization: saveOptimization,
    deleteOptimization: deleteOptimization,
    optimizeHistory: optimizeHistory,
    readSse: readSse,
    interviewChat: interviewChat,
    interviewSummary: interviewSummary,
    interviewJobs: interviewJobs,
    interviewFavorites: interviewFavorites,
    companyDna: companyDna,
    interviewRealtimeTicket: interviewRealtimeTicket,
    interviewTurnPlan: interviewTurnPlan,
    interviewAsrFallback: interviewAsrFallback,
    interviewTtsFallback: interviewTtsFallback,
    interviewFeedback: interviewFeedback,
    dashboardInterviews: dashboardInterviews,
    dashboardInterviewDetail: dashboardInterviewDetail,
    recommendationContext: recommendationContext,
    jobRecommendations: jobRecommendations,
    mapResumeFacts: resumeFacts,
    resumeItems: [],
    resumesById: new Map(),
    resumesReady: false,
    profile: null,
    loadProfile: loadProfile,
    updateProfile: updateProfile,
    uploadAvatar: uploadAvatar,
    deleteAvatar: deleteAvatar,
    meProfile: null,
    credits: null,
    creditsReady: false,
    refreshCredits: loadCredits,
    favoriteIds: new Set(),
    favoriteJobs: [],
    favoritesReady: false,
    savedKeys: new Set(),
    idByKey: new Map(),
    jobs: null,
    jobsOffset: 0,
    raw: null,
    pagination: null,
    total: null,
    query: '',
    filters: {
      search: '',
      continents: [],
      countries: [],
      kinds: [],
      modes: [],
      bands: [],
      functions: [],
      domains: [],
      tracks: [],
      skills: [],
      directions: [],
      sponsorship: '',
      posted: '',
      salaryMin: 0,
      salaryMax: 0,
      sort: '',
    },
    serverActive: false,
    jobsReady: false,
    jobsError: null,
    jobStats: null,
    jobStatsError: null,
    refreshJobStats: loadJobStats,
    cacheHit: false,
    appReady: false,
    markAppReady: markAppReady,
    bootstrap: null,
  };

  var initialWarm = tryWarmJobs();
  // Kick off the public /api/jobs fetch immediately so it overlaps with ES module
  // loading instead of waiting for DOMContentLoaded, while keeping session isolation
  // and user-slice hydration on DOMContentLoaded (after main.js registers _moduleEntry).
  var initialSession = readSession();
  if (!initialSession || !isSessionExpiring(initialSession)) {
    startJobsFetch(initialWarm).catch(function () {});
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshStaleJobStats();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      boot(initialWarm);
    });
  } else {
    boot(initialWarm);
  }
})();
