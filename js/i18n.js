/* ==================================================== Liorvix Global i18n Runtime
 * Zero-dependency client i18n engine shared across /, /about, /login, and /app.
 *
 * Canonical locale order (strictly preserved in every switcher):
 *   1. en     — English (global default)
 *   2. zh-TW  — 繁體中文
 *   3. zh-CN  — 简体中文
 *
 * Persistence:
 *   - localStorage['lrx_lang'] (primary)
 *   - localStorage['locale']   (synced for Next.js /auth/callback)
 *   - cookie lrx_lang          (synced for backend APIs)
 * ==================================================== */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'lrx_lang';
  var LEGACY_KEY = 'locale';
  var COOKIE_KEY = 'lrx_lang';
  var DEFAULT_LOCALE = 'en';

  var LOCALES = [
    { code: 'en',    label: 'English', compact: 'EN', short: 'EN', htmlLang: 'en',      altcha: 'en',    intl: 'en-US' },
    { code: 'zh-TW', label: '繁體中文', compact: '繁體', short: '繁體', htmlLang: 'zh-Hant', altcha: 'zh-tw', intl: 'zh-TW' },
    { code: 'zh-CN', label: '简体中文', compact: '简体', short: '简体', htmlLang: 'zh-CN',   altcha: 'zh-cn', intl: 'zh-CN' },
  ];

  var LOCALE_BY_CODE = {
    'en': LOCALES[0],
    'zh-TW': LOCALES[1],
    'zh-CN': LOCALES[2],
  };

  var MESSAGES = {
    'en': Object.create(null),
    'zh-TW': Object.create(null),
    'zh-CN': Object.create(null),
  };

  var listeners = [];
  var cssInjected = false;
  var globalDocBound = false;

  function normalizeLocale(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var s = raw.trim().toLowerCase().replace(/_/g, '-');
    if (s === 'en' || s.indexOf('en-') === 0) return 'en';
    if (s === 'zh-tw' || s === 'zh-hk' || s === 'zh-mo' || s === 'zh-hant' || s.indexOf('zh-hant-') === 0) return 'zh-TW';
    if (s === 'zh-cn' || s === 'zh-sg' || s === 'zh-hans' || s.indexOf('zh-hans-') === 0 || s === 'zh') return 'zh-CN';
    return null;
  }

  function readCookie(name) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) {
      return null;
    }
  }

  function writeCookie(name, val) {
    try {
      document.cookie = name + '=' + encodeURIComponent(val) + '; path=/; max-age=31536000; SameSite=Lax';
    } catch (e) {}
  }

  function readInitialLocale() {
    // Allow ?lang=en|zh-TW|zh-CN override for direct links / testing
    try {
      var params = new URLSearchParams(root.location && root.location.search || '');
      var qLang = normalizeLocale(params.get('lang'));
      if (qLang) {
        persistLocale(qLang);
        return qLang;
      }
    } catch (e) {}
    try {
      var saved = normalizeLocale(localStorage.getItem(STORAGE_KEY));
      if (saved) return saved;
    } catch (e) {}
    var c = normalizeLocale(readCookie(COOKIE_KEY));
    if (c) return c;
    return DEFAULT_LOCALE;
  }

  function persistLocale(code) {
    try {
      localStorage.setItem(STORAGE_KEY, code);
      localStorage.setItem(LEGACY_KEY, code);
    } catch (e) {}
    writeCookie(COOKIE_KEY, code);
  }

  var currentLocale = readInitialLocale();

  function syncHtmlAttributes() {
    var meta = LOCALE_BY_CODE[currentLocale] || LOCALES[0];
    try {
      document.documentElement.lang = meta.htmlLang;
      document.documentElement.setAttribute('data-lang', meta.code);
    } catch (e) {}
  }
  syncHtmlAttributes();

  function registerMessages(locale, dict) {
    var code = normalizeLocale(locale);
    if (!code || !dict || typeof dict !== 'object') return;
    var bucket = MESSAGES[code];
    var keys = Object.keys(dict);
    for (var i = 0; i < keys.length; i++) {
      bucket[keys[i]] = dict[keys[i]];
    }
  }

  function registerTriples(map) {
    if (!map || typeof map !== 'object') return;
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var triple = map[k];
      if (!Array.isArray(triple)) continue;
      if (triple[0] != null) MESSAGES['en'][k] = triple[0];
      if (triple[1] != null) MESSAGES['zh-TW'][k] = triple[1];
      if (triple[2] != null) MESSAGES['zh-CN'][k] = triple[2];
    }
  }

  function interpolate(str, vars) {
    if (!vars || typeof str !== 'string') return str;
    return str.replace(/\{(\w+)\}/g, function (match, name) {
      return Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
        ? String(vars[name])
        : match;
    });
  }

  function t(key, vars, fallback) {
    var bucket = MESSAGES[currentLocale] || MESSAGES['en'];
    var val = bucket[key];
    if (val === undefined) val = MESSAGES['en'][key];
    if (val === undefined) val = fallback !== undefined ? fallback : key;
    return interpolate(val, vars);
  }

  function pick(map) {
    if (!map || typeof map !== 'object') return '';
    if (Object.prototype.hasOwnProperty.call(map, currentLocale) && map[currentLocale] != null) {
      return map[currentLocale];
    }
    if (Object.prototype.hasOwnProperty.call(map, 'en') && map.en != null) return map.en;
    return map['zh-TW'] || map['zh-CN'] || '';
  }

  function getLocale() { return currentLocale; }
  function isEn() { return currentLocale === 'en'; }
  function isZh() { return currentLocale !== 'en'; }
  function getMeta() { return LOCALE_BY_CODE[currentLocale] || LOCALES[0]; }
  function intlLocale() { return getMeta().intl; }
  function htmlLang() { return getMeta().htmlLang; }
  function altchaLang() { return getMeta().altcha; }

  function headers(extra) {
    var out = { 'X-Liorvix-Locale': currentLocale };
    if (extra && typeof extra === 'object') {
      var keys = Object.keys(extra);
      for (var i = 0; i < keys.length; i++) out[keys[i]] = extra[keys[i]];
    }
    return out;
  }

  function fmtNum(n, opts) {
    if (n === null || n === undefined || !isFinite(Number(n))) return '—';
    try {
      return new Intl.NumberFormat(intlLocale(), opts || { maximumFractionDigits: 2 }).format(Number(n));
    } catch (e) {
      return String(n);
    }
  }

  function fmtDate(value, opts) {
    if (!value) return '';
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleDateString(intlLocale(), opts || { month: 'short', day: 'numeric' });
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  function fmtDateTime(value, opts) {
    if (!value) return '';
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString(intlLocale(), opts || { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function fmtRelTime(value) {
    if (value == null || value === '') return '';
    var sec;
    if (typeof value === 'number' && value >= 0 && value < 1e10) {
      sec = Math.floor(value);
    } else {
      var ts = value instanceof Date ? value.getTime() : new Date(value).getTime();
      if (!isFinite(ts)) return '';
      sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    }
    if (sec < 60) return pick({ en: 'Just now', 'zh-TW': '剛剛', 'zh-CN': '刚刚' });
    var min = Math.floor(sec / 60);
    if (min < 60) return pick({ en: min + 'm ago', 'zh-TW': min + ' 分鐘前', 'zh-CN': min + ' 分钟前' });
    var hr = Math.floor(min / 60);
    if (hr < 24) return pick({ en: hr + 'h ago', 'zh-TW': hr + ' 小時前', 'zh-CN': hr + ' 小时前' });
    var day = Math.floor(hr / 24);
    if (day < 30) return pick({ en: day + 'd ago', 'zh-TW': day + ' 天前', 'zh-CN': day + ' 天前' });
    var mon = Math.floor(day / 30);
    if (mon < 12) return pick({ en: mon + 'mo ago', 'zh-TW': mon + ' 個月前', 'zh-CN': mon + ' 个月前' });
    var yr = Math.floor(day / 365);
    return pick({ en: yr + 'y ago', 'zh-TW': yr + ' 年前', 'zh-CN': yr + ' 年前' });
  }

  // Country names across EN / zh-TW / zh-CN (backed by Intl.DisplayNames + explicit overrides)
  var COUNTRY_OVERRIDES = {
    'en': {
      US: 'United States', GB: 'United Kingdom', UK: 'United Kingdom', CA: 'Canada', AU: 'Australia',
      NZ: 'New Zealand', SG: 'Singapore', HK: 'Hong Kong', MO: 'Macau', TW: 'Taiwan', CN: 'China',
      JP: 'Japan', KR: 'South Korea', IN: 'India', DE: 'Germany', FR: 'France', NL: 'Netherlands',
      IE: 'Ireland', CH: 'Switzerland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland',
      ES: 'Spain', PT: 'Portugal', IT: 'Italy', PL: 'Poland', CZ: 'Czechia', AT: 'Austria',
      BE: 'Belgium', LU: 'Luxembourg', AE: 'UAE', SA: 'Saudi Arabia', QA: 'Qatar', IL: 'Israel',
      TR: 'Turkey', BR: 'Brazil', MX: 'Mexico', AR: 'Argentina', CL: 'Chile', CO: 'Colombia',
      ZA: 'South Africa', EG: 'Egypt', TH: 'Thailand', VN: 'Vietnam', MY: 'Malaysia', ID: 'Indonesia',
      PH: 'Philippines', UA: 'Ukraine', RO: 'Romania', GR: 'Greece', HU: 'Hungary',
    },
    'zh-TW': {
      US: '美國', GB: '英國', UK: '英國', CA: '加拿大', AU: '澳洲', NZ: '紐西蘭', SG: '新加坡',
      JP: '日本', KR: '南韓', CN: '中國', HK: '中國香港', MO: '中國澳門', TW: '中國台灣', IN: '印度',
      DE: '德國', FR: '法國', NL: '荷蘭', IE: '愛爾蘭', CH: '瑞士', SE: '瑞典', NO: '挪威', DK: '丹麥',
      FI: '芬蘭', ES: '西班牙', PT: '葡萄牙', IT: '義大利', PL: '波蘭', CZ: '捷克', AT: '奧地利',
      BE: '比利時', LU: '盧森堡', AE: '阿聯酋', SA: '沙烏地阿拉伯', QA: '卡達', IL: '以色列',
      TR: '土耳其', BR: '巴西', MX: '墨西哥', AR: '阿根廷', CL: '智利', CO: '哥倫比亞',
      ZA: '南非', EG: '埃及', TH: '泰國', VN: '越南', MY: '馬來西亞', ID: '印尼', PH: '菲律賓',
      UA: '烏克蘭', RO: '羅馬尼亞', GR: '希臘', HU: '匈牙利',
    },
    'zh-CN': {
      US: '美国', GB: '英国', UK: '英国', CA: '加拿大', AU: '澳大利亚', NZ: '新西兰', SG: '新加坡',
      JP: '日本', KR: '韩国', CN: '中国', HK: '中国香港', MO: '中国澳门', TW: '中国台湾', IN: '印度',
      DE: '德国', FR: '法国', NL: '荷兰', IE: '爱尔兰', CH: '瑞士', SE: '瑞典', NO: '挪威', DK: '丹麦',
      FI: '芬兰', ES: '西班牙', PT: '葡萄牙', IT: '意大利', PL: '波兰', CZ: '捷克', AT: '奥地利',
      BE: '比利时', LU: '卢森堡', AE: '阿联酋', SA: '沙特阿拉伯', QA: '卡塔尔', IL: '以色列',
      TR: '土耳其', BR: '巴西', MX: '墨西哥', AR: '阿根廷', CL: '智利', CO: '哥伦比亚',
      ZA: '南非', EG: '埃及', TH: '泰国', VN: '越南', MY: '马来西亚', ID: '印尼', PH: '菲律宾',
      UA: '乌克兰', RO: '罗马尼亚', GR: '希腊', HU: '匈牙利',
    },
  };

  var displayNamesCache = {};
  function getRegionDisplayNames(loc) {
    if (!displayNamesCache[loc]) {
      try {
        var tag = loc === 'zh-TW' ? 'zh-Hant' : loc === 'zh-CN' ? 'zh-Hans' : 'en';
        displayNamesCache[loc] = typeof Intl !== 'undefined' && Intl.DisplayNames
          ? new Intl.DisplayNames([tag], { type: 'region' })
          : null;
      } catch (e) {
        displayNamesCache[loc] = null;
      }
    }
    return displayNamesCache[loc];
  }

  function fmtCountry(code, fallbackName) {
    var upper = String(code || '').trim().toUpperCase();
    if (!upper) return fallbackName || '';
    var ov = COUNTRY_OVERRIDES[currentLocale] && COUNTRY_OVERRIDES[currentLocale][upper];
    if (ov) return ov;
    var iso = upper === 'UK' ? 'GB' : upper;
    if (/^[A-Z]{2}$/.test(iso)) {
      var dn = getRegionDisplayNames(currentLocale);
      if (dn) {
        try {
          var resolved = dn.of(iso);
          if (resolved && resolved !== iso) return resolved;
        } catch (e) {}
      }
    }
    return fallbackName || upper;
  }

  function hasKey(key) {
    var bucket = MESSAGES[currentLocale] || MESSAGES['en'];
    return (bucket && bucket[key] !== undefined) || MESSAGES['en'][key] !== undefined;
  }

  function applyDom(container) {
    var scope = container || document;
    if (!scope || !scope.querySelectorAll) return;

    // Document-level title & meta description
    if (scope === document) {
      var titleEl = document.querySelector('title[data-i18n]');
      if (titleEl) {
        var tk = titleEl.getAttribute('data-i18n');
        if (tk && hasKey(tk)) document.title = t(tk);
      }
      var metas = document.querySelectorAll('meta[data-i18n-content]');
      for (var m = 0; m < metas.length; m++) {
        var mk = metas[m].getAttribute('data-i18n-content');
        if (mk && hasKey(mk)) metas[m].setAttribute('content', t(mk));
      }
    }

    var nodes, i, el, key;

    nodes = scope.querySelectorAll('[data-i18n]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      if (el.tagName === 'TITLE') continue;
      key = el.getAttribute('data-i18n');
      if (key && hasKey(key)) el.textContent = t(key);
    }

    nodes = scope.querySelectorAll('[data-i18n-html]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      key = el.getAttribute('data-i18n-html');
      if (key && hasKey(key)) el.innerHTML = t(key);
    }

    nodes = scope.querySelectorAll('[data-i18n-placeholder]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      key = el.getAttribute('data-i18n-placeholder');
      if (key && hasKey(key)) el.setAttribute('placeholder', t(key));
    }

    nodes = scope.querySelectorAll('[data-i18n-aria]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      key = el.getAttribute('data-i18n-aria');
      if (key && hasKey(key)) el.setAttribute('aria-label', t(key));
    }

    nodes = scope.querySelectorAll('[data-i18n-title]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      key = el.getAttribute('data-i18n-title');
      if (key && hasKey(key)) el.setAttribute('title', t(key));
    }

    // Sync ALTCHA widget language
    var altchaWidgets = scope.querySelectorAll('altcha-widget');
    var aLang = altchaLang();
    for (i = 0; i < altchaWidgets.length; i++) {
      var aw = altchaWidgets[i];
      if (aw.getAttribute('language') !== aLang) {
        aw.setAttribute('language', aLang);
      }
      try {
        if ('language' in aw) aw.language = aLang;
      } catch (e) {}
    }

    updateAllSwitchers(scope);
  }

  /* ---- Language Switcher UI ---- */
  function injectStyles() {
    if (cssInjected || !document.head) return;
    cssInjected = true;
    var style = document.createElement('style');
    style.id = 'lrx-i18n-css';
    style.textContent = [
      '.lrx-lang{position:relative;display:inline-flex;align-items:center;flex:none}',
      '.lrx-lang-btn{display:grid;place-items:center;padding:0;cursor:pointer;background:transparent;color:inherit;transition:color .16s ease,border-color .16s ease,background-color .16s ease}',
      '.lrx-lang-btn:focus-visible{outline:2px solid var(--focus,rgba(0,29,33,.45));outline-offset:2px}',
      '.lrx-lang-btn svg.lrx-lang-ico{width:15px;height:15px;display:block;flex:none}',
      /* Variant: nav (home.html / about.html) — 34x34 circle matching .theme-btn */
      '.lrx-lang[data-variant="nav"] .lrx-lang-btn{width:34px;height:34px;border-radius:9999px;border:1px solid var(--nfg-line,rgba(0,29,33,.18));color:var(--nfg-2,rgba(0,29,33,.62));background:transparent}',
      '.lrx-lang[data-variant="nav"] .lrx-lang-btn:hover,.lrx-lang[data-variant="nav"].open .lrx-lang-btn{color:var(--nfg,#001D21);border-color:var(--nfg,#001D21);background:var(--nfg-hover,rgba(0,29,33,.05))}',
      '.nav.solid .lrx-lang[data-variant="nav"] .lrx-lang-btn{border-color:var(--line,rgba(0,29,33,.14));background:transparent}',
      '.nav.solid .lrx-lang[data-variant="nav"] .lrx-lang-btn:hover,.nav.solid .lrx-lang[data-variant="nav"].open .lrx-lang-btn{border-color:var(--ink,#001D21);color:var(--ink,#001D21);background:var(--sur-2,rgba(0,29,33,.04))}',
      /* Variant: topbar (login.html) — 32x32 circle */
      '.lrx-lang[data-variant="topbar"] .lrx-lang-btn{width:32px;height:32px;border-radius:9999px;border:1px solid var(--line,#E4E3DC);background:#FFFFFF;color:var(--muted,#5C6664)}',
      '.lrx-lang[data-variant="topbar"] .lrx-lang-btn:hover,.lrx-lang[data-variant="topbar"].open .lrx-lang-btn{color:var(--ink,#001D21);border-color:var(--ink,#001D21);background:#FCFBF7}',
      /* Variant: side (index.html bottom utility row — standalone button next to theme button) */
      '.lrx-lang[data-variant="side"]{flex:1 1 0;display:flex}',
      '.lrx-lang[data-variant="side"] .lrx-lang-btn{width:100%;height:34px;border-radius:10px;border:1px solid rgba(249,249,247,.10);background:rgba(255,255,255,.045);color:rgba(249,249,247,.62)}',
      '.lrx-lang[data-variant="side"] .lrx-lang-btn:hover,.lrx-lang[data-variant="side"].open .lrx-lang-btn{color:var(--lime,#E4F222);border-color:rgba(228,242,34,.52);background:rgba(228,242,34,.11)}',
      /* Dropdown popover */
      '.lrx-lang-menu{position:absolute;top:calc(100% + 8px);right:0;min-width:146px;padding:5px;border-radius:12px;border:1px solid var(--line,rgba(0,29,33,.12));background:var(--sur,#FFFFFF);color:var(--ink,#001D21);box-shadow:0 16px 38px -12px rgba(0,29,33,.24),0 2px 6px rgba(0,29,33,.06);z-index:1200;display:none;flex-direction:column;gap:2px}',
      'html[data-theme="dark"] .lrx-lang-menu{background:#121E20;border-color:rgba(249,249,247,.14);color:#F3F4F1;box-shadow:0 18px 42px -10px rgba(0,0,0,.72)}',
      '.lrx-lang.open .lrx-lang-menu{display:flex}',
      /* Sidebar popover opens UPWARD above the bottom dock; dark-themed to match sidebar */
      '.lrx-lang[data-variant="side"] .lrx-lang-menu{top:auto;bottom:calc(100% + 10px);left:0;right:auto;min-width:168px;background:#131C1E;border-color:rgba(249,249,247,.13);color:#F3F4F1;box-shadow:0 18px 42px -10px rgba(0,0,0,.75)}',
      '.lrx-lang[data-variant="side"] .lrx-lang-opt:hover{background:rgba(255,255,255,.08)}',
      '.lrx-lang[data-variant="side"] .lrx-lang-opt.on{background:rgba(228,242,34,.15);color:#E4F222}',
      /* Collapsed desktop rail (html.side-mini): button fills 40x34 slot; menu opens cleanly to the right */
      '@media (min-width:901px){html.side-mini .lrx-lang[data-variant="side"]{flex:0 0 auto;width:40px;height:34px}html.side-mini .lrx-lang[data-variant="side"] .lrx-lang-btn{width:40px;height:34px;border-radius:9px;border:1px solid rgba(249,249,247,.12);background:rgba(255,255,255,.045)}html.side-mini .lrx-lang[data-variant="side"] .lrx-lang-btn:hover,html.side-mini .lrx-lang[data-variant="side"].open .lrx-lang-btn{border-color:rgba(228,242,34,.52);background:rgba(228,242,34,.11)}html.side-mini .lrx-lang[data-variant="side"] .lrx-lang-menu{left:calc(100% + 12px);bottom:0;top:auto;right:auto}}',
      '.lrx-lang-opt{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 11px;border:0;border-radius:8px;background:transparent;color:inherit;font-family:inherit;font-size:12.5px;font-weight:500;text-align:left;cursor:pointer;white-space:nowrap;transition:background-color .12s ease,color .12s ease}',
      '.lrx-lang-opt:hover{background:rgba(0,29,33,.06)}',
      'html[data-theme="dark"] .lrx-lang-opt:hover{background:rgba(255,255,255,.08)}',
      '.lrx-lang-opt.on{background:rgba(228,242,34,.22);color:var(--ink,#001D21);font-weight:600}',
      'html[data-theme="dark"] .lrx-lang-opt.on{background:rgba(228,242,34,.16);color:#E4F222}',
      '.lrx-lang-opt .lrx-lang-chk{width:13px;height:13px;opacity:0;flex:none}',
      '.lrx-lang-opt.on .lrx-lang-chk{opacity:1}',
      /* Mobile topbars (<=900px) */
      '@media (max-width:900px){.lrx-lang[data-variant="nav"] .lrx-lang-btn{width:40px;height:40px}.lrx-lang[data-variant="side"]{flex:0 0 auto;width:36px;height:36px}.lrx-lang[data-variant="side"] .lrx-lang-btn{width:36px;height:36px;border-radius:9px;border:1px solid rgba(249,249,247,.14);background:rgba(255,255,255,.05)}.lrx-lang[data-variant="side"] .lrx-lang-menu{top:calc(100% + 8px);bottom:auto;right:0;left:auto}}',
      /* Segmented variant (Settings view & mobile drawer — full labels) */
      '.lrx-lang-seg{display:inline-flex;align-items:center;gap:4px;padding:3px;border-radius:10px;border:1px solid var(--line,rgba(11,22,24,.12));background:var(--sur-2,rgba(11,22,24,.04))}',
      'html[data-theme="dark"] .lrx-lang-seg{border-color:rgba(249,249,247,.12);background:rgba(255,255,255,.04)}',
      '.lrx-lang-seg button{border:0;border-radius:7px;padding:6px 11px;background:transparent;color:var(--muted,#5A6668);font-family:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;transition:background-color .14s ease,color .14s ease}',
      '.lrx-lang-seg button:hover{color:var(--ink,#0B1618)}',
      'html[data-theme="dark"] .lrx-lang-seg button:hover{color:#F3F4F1}',
      '.lrx-lang-seg button.on{background:var(--sur,#FFFFFF);color:var(--ink,#0B1618);font-weight:600;box-shadow:0 1px 3px rgba(11,22,24,.1)}',
      'html[data-theme="dark"] .lrx-lang-seg button.on{background:#1B2B2E;color:#E4F222;box-shadow:none}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function closeAllMenus(except) {
    var open = document.querySelectorAll('.lrx-lang.open');
    for (var i = 0; i < open.length; i++) {
      if (open[i] !== except) {
        open[i].classList.remove('open');
        var btn = open[i].querySelector('.lrx-lang-btn');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    }
  }

  function bindGlobalDocHandlers() {
    if (globalDocBound) return;
    globalDocBound = true;
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest || !e.target.closest('.lrx-lang')) {
        closeAllMenus(null);
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAllMenus(null);
    });
  }

  function switcherAriaLabel() {
    var meta = getMeta();
    return pick({
      en: 'Language: ' + meta.label,
      'zh-TW': '語言：' + meta.label,
      'zh-CN': '语言：' + meta.label,
    });
  }

  function mountSwitcherEl(host) {
    if (!host || host.getAttribute('data-lang-mounted') === '1') return;
    injectStyles();
    bindGlobalDocHandlers();
    host.setAttribute('data-lang-mounted', '1');

    var variant = host.getAttribute('data-lang-switch') || 'nav';

    if (variant === 'segmented' || variant === 'drawer') {
      host.classList.add('lrx-lang-seg');
      host.setAttribute('role', 'group');
      host.setAttribute('aria-label', switcherAriaLabel());
      host.innerHTML = LOCALES.map(function (loc) {
        var isOn = loc.code === currentLocale;
        return '<button type="button"'
          + (isOn ? ' class="on"' : '')
          + ' data-lang-choice="' + loc.code + '"'
          + ' aria-pressed="' + (isOn ? 'true' : 'false') + '">'
          + loc.label
          + '</button>';
      }).join('');
      host.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-lang-choice]') : null;
        if (!btn) return;
        setLocale(btn.getAttribute('data-lang-choice'));
      });
      return;
    }

    var aria = switcherAriaLabel();
    host.classList.add('lrx-lang');
    host.setAttribute('data-variant', variant);
    host.innerHTML =
      '<button type="button" class="lrx-lang-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="' + aria + '" title="' + aria + '">' +
        '<svg class="lrx-lang-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18"/></svg>' +
      '</button>' +
      '<div class="lrx-lang-menu" role="listbox" aria-label="' + aria + '">' +
        LOCALES.map(function (loc) {
          var isOn = loc.code === currentLocale;
          return '<button type="button" class="lrx-lang-opt' + (isOn ? ' on' : '') + '" role="option" data-lang-choice="' + loc.code + '" aria-selected="' + (isOn ? 'true' : 'false') + '">' +
            '<span>' + loc.label + '</span>' +
            '<svg class="lrx-lang-chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>' +
          '</button>';
        }).join('') +
      '</div>';

    var trigger = host.querySelector('.lrx-lang-btn');
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = !host.classList.contains('open');
      closeAllMenus(willOpen ? host : null);
      host.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    host.querySelector('.lrx-lang-menu').addEventListener('click', function (e) {
      var opt = e.target && e.target.closest ? e.target.closest('[data-lang-choice]') : null;
      if (!opt) return;
      e.stopPropagation();
      var chosen = opt.getAttribute('data-lang-choice');
      closeAllMenus(null);
      setLocale(chosen);
    });
  }

  function updateAllSwitchers(scope) {
    var rootEl = scope || document;
    var aria = switcherAriaLabel();
    var hosts = rootEl.querySelectorAll('[data-lang-switch]');
    for (var i = 0; i < hosts.length; i++) {
      var h = hosts[i];
      if (h.getAttribute('data-lang-mounted') !== '1') {
        mountSwitcherEl(h);
        continue;
      }
      var btn = h.querySelector('.lrx-lang-btn');
      if (btn) {
        btn.setAttribute('aria-label', aria);
        btn.setAttribute('title', aria);
      }
      var menu = h.querySelector('.lrx-lang-menu');
      if (menu) menu.setAttribute('aria-label', aria);
      if (h.classList.contains('lrx-lang-seg')) h.setAttribute('aria-label', aria);

      var opts = h.querySelectorAll('[data-lang-choice]');
      for (var j = 0; j < opts.length; j++) {
        var o = opts[j];
        var isOn = o.getAttribute('data-lang-choice') === currentLocale;
        o.classList.toggle('on', isOn);
        if (o.hasAttribute('aria-selected')) o.setAttribute('aria-selected', isOn ? 'true' : 'false');
        if (o.hasAttribute('aria-pressed')) o.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      }
    }
  }

  function mountSwitchers(scope) {
    var rootEl = scope || document;
    var hosts = rootEl.querySelectorAll('[data-lang-switch]');
    for (var i = 0; i < hosts.length; i++) mountSwitcherEl(hosts[i]);
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    };
  }

  function setLocale(next, opts) {
    var code = normalizeLocale(next);
    if (!code) return currentLocale;
    var changed = code !== currentLocale;
    currentLocale = code;
    if (!opts || opts.persist !== false) {
      persistLocale(code);
    }
    syncHtmlAttributes();
    applyDom(document);
    if (changed || (opts && opts.force)) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](code); } catch (e) { console.error('[i18n] listener error', e); }
      }
      try {
        root.dispatchEvent(new CustomEvent('lrx:localechange', { detail: { locale: code } }));
      } catch (e) {}
    }
    return currentLocale;
  }

  // Cross-tab language synchronization
  if (root.addEventListener) {
    root.addEventListener('storage', function (e) {
      if (e.key !== STORAGE_KEY && e.key !== LEGACY_KEY) return;
      var code = normalizeLocale(e.newValue);
      if (code && code !== currentLocale) {
        setLocale(code, { persist: false });
      }
    });
  }

  // Auto-apply DOM & mount switchers once DOM is ready
  function bootDom() {
    mountSwitchers(document);
    applyDom(document);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootDom);
    } else {
      bootDom();
    }
  }

  root.LXR_I18N = {
    LOCALES: LOCALES,
    DEFAULT_LOCALE: DEFAULT_LOCALE,
    STORAGE_KEY: STORAGE_KEY,
    normalizeLocale: normalizeLocale,
    getLocale: getLocale,
    setLocale: setLocale,
    isEn: isEn,
    isZh: isZh,
    intlLocale: intlLocale,
    htmlLang: htmlLang,
    altchaLang: altchaLang,
    headers: headers,
    registerMessages: registerMessages,
    registerTriples: registerTriples,
    t: t,
    pick: pick,
    fmtNum: fmtNum,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    fmtRelTime: fmtRelTime,
    fmtCountry: fmtCountry,
    applyDom: applyDom,
    mountSwitchers: mountSwitchers,
    onChange: onChange,
    _messages: MESSAGES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
