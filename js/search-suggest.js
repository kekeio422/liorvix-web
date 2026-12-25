// Instant company / city / role autocomplete dropdown for #v-jobs search box.
import { state } from './state.js';
import { esc, companyMonogram, companyTone, sameOriginLogoUrl } from './ui.js';
import { t } from './i18n-mod.js';

const SUGGEST_CACHE = new Map();
const MAX_CACHE = 80;

function formatCount(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '';
  return num >= 1000 ? (num / 1000).toFixed(num >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(num);
}

function highlightMatch(text, query) {
  const raw = String(text || '');
  const q = String(query || '').trim();
  if (!q) return esc(raw);
  const idx = raw.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return esc(raw);
  return esc(raw.slice(0, idx))
    + '<mark class="ss-hl">' + esc(raw.slice(idx, idx + q.length)) + '</mark>'
    + esc(raw.slice(idx + q.length));
}

function cacheSet(key, value) {
  if (SUGGEST_CACHE.size >= MAX_CACHE) {
    const first = SUGGEST_CACHE.keys().next().value;
    if (first !== undefined) SUGGEST_CACHE.delete(first);
  }
  SUGGEST_CACHE.set(key, value);
}

let activeClose = null;

export function closeSearchSuggest() {
  if (typeof activeClose === 'function') activeClose();
}

export function initSearchSuggest({ input, host, onPick }) {
  if (!input || !host) return { close() {} };

  let pop = host.querySelector('#qSuggest');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'qSuggest';
    pop.className = 'search-suggest';
    pop.setAttribute('role', 'listbox');
    pop.setAttribute('aria-label', t('suggest.aria'));
    pop.hidden = true;
    host.appendChild(pop);
  }

  let open = false;
  let items = [];
  let activeIdx = -1;
  let timer = 0;
  let reqSeq = 0;

  const setActive = (idx) => {
    activeIdx = idx;
    const nodes = pop.querySelectorAll('.ss-item');
    nodes.forEach((node, i) => {
      const on = i === activeIdx;
      node.classList.toggle('is-active', on);
      node.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && typeof node.scrollIntoView === 'function') {
        try { node.scrollIntoView({ block: 'nearest' }); } catch {}
      }
    });
  };

  const close = () => {
    clearTimeout(timer);
    open = false;
    activeIdx = -1;
    items = [];
    pop.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  activeClose = close;

  const pickIndex = (idx) => {
    const picked = items[idx];
    if (!picked) return false;
    close();
    input.value = picked.query;
    onPick(picked.query, picked);
    return true;
  };

  const render = (data, query) => {
    const companies = Array.isArray(data && data.companies) ? data.companies : [];
    const cities = Array.isArray(data && data.cities) ? data.cities : [];
    const roles = Array.isArray(data && data.roles) ? data.roles : [];

    items = [];
    const sections = [];

    if (companies.length) {
      const rows = companies.map((c) => {
        const idx = items.length;
        items.push({ kind: 'company', query: c.name, label: c.name });
        const mono = companyMonogram(c.name);
        const tone = companyTone(c.name);
        const cnt = formatCount(c.jobCount);
        const badge = cnt ? t('suggest.openBadge', { n: cnt }) : (c.ticker || t('suggest.companyFallback'));
        const logoSrc = c.logoUrl ? sameOriginLogoUrl(c.logoUrl) : '';
        const mark = logoSrc
          ? '<span class="ss-av"><img src="' + esc(logoSrc) + '" alt="" loading="lazy" onerror="this.parentNode.textContent=\'' + esc(mono) + '\'"/></span>'
          : '<span class="ss-av ss-av-m" style="background:' + tone.bg + ';color:' + tone.fg + '">' + esc(mono) + '</span>';
        return '<button type="button" class="ss-item" role="option" aria-selected="false" data-ss-idx="' + idx + '">'
          + mark
          + '<span class="ss-main"><span class="ss-name">' + highlightMatch(c.name, query) + '</span>'
          + (c.ticker ? '<span class="ss-sub">' + esc(c.ticker) + '</span>' : '')
          + '</span>'
          + '<span class="ss-meta">' + esc(badge) + '</span>'
          + '</button>';
      }).join('');
      sections.push('<div class="ss-sec"><div class="ss-hd">' + esc(t('suggest.secCompanies')) + '</div>' + rows + '</div>');
    }

    if (cities.length) {
      const rows = cities.map((c) => {
        const idx = items.length;
        items.push({ kind: 'city', query: c.query || c.label, label: c.label });
        return '<button type="button" class="ss-item" role="option" aria-selected="false" data-ss-idx="' + idx + '">'
          + '<span class="ss-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/></svg></span>'
          + '<span class="ss-main"><span class="ss-name">' + highlightMatch(c.label, query) + '</span></span>'
          + (c.countryCode ? '<span class="ss-meta">' + esc(c.countryCode) + '</span>' : '')
          + '</button>';
      }).join('');
      sections.push('<div class="ss-sec"><div class="ss-hd">' + esc(t('suggest.secCities')) + '</div>' + rows + '</div>');
    }

    if (roles.length) {
      const rows = roles.map((r) => {
        const idx = items.length;
        items.push({ kind: 'role', query: r.query || r.label, label: r.label });
        return '<button type="button" class="ss-item" role="option" aria-selected="false" data-ss-idx="' + idx + '">'
          + '<span class="ss-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>'
          + '<span class="ss-main"><span class="ss-name">' + highlightMatch(r.label, query) + '</span></span>'
          + '<span class="ss-meta">' + esc(t('suggest.roleBadge')) + '</span>'
          + '</button>';
      }).join('');
      sections.push('<div class="ss-sec"><div class="ss-hd">' + esc(t('suggest.secRoles')) + '</div>' + rows + '</div>');
    }

    if (!sections.length) {
      close();
      return;
    }

    pop.innerHTML = sections.join('');
    pop.hidden = false;
    open = true;
    activeIdx = -1;
    input.setAttribute('aria-expanded', 'true');
  };

  const fetchSuggestions = (raw) => {
    const q = String(raw || '').trim();
    if (!q || state.S.tab === 'saved' || !window.LXR || typeof window.LXR.suggestJobs !== 'function') {
      close();
      return;
    }
    const key = q.toLowerCase();
    if (SUGGEST_CACHE.has(key)) {
      render(SUGGEST_CACHE.get(key), q);
      return;
    }
    const seq = ++reqSeq;
    window.LXR.suggestJobs(q)
      .then((data) => {
        if (seq !== reqSeq || document.activeElement !== input) return;
        if (String(input.value || '').trim().toLowerCase() !== key) return;
        cacheSet(key, data);
        render(data, q);
      })
      .catch(() => {
        if (seq === reqSeq) close();
      });
  };

  const scheduleFetch = (raw) => {
    clearTimeout(timer);
    const q = String(raw || '').trim();
    if (!q) {
      close();
      return;
    }
    timer = setTimeout(() => fetchSuggestions(q), 110);
  };

  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'qSuggest');
  input.setAttribute('aria-expanded', 'false');

  input.addEventListener('input', (e) => scheduleFetch(e.target.value));
  input.addEventListener('focus', () => {
    if (String(input.value || '').trim()) scheduleFetch(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (!open || !items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((activeIdx + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIdx <= 0 ? items.length - 1 : activeIdx - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      pickIndex(activeIdx);
    }
  });

  pop.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('[data-ss-idx]');
    if (!btn) return;
    e.preventDefault();
    const idx = Number(btn.getAttribute('data-ss-idx'));
    if (Number.isInteger(idx)) pickIndex(idx);
  });

  document.addEventListener('click', (e) => {
    if (open && !host.contains(e.target)) close();
  });

  return { close };
}
