// Candidate profile state, inline editing, gap actions, and resume-to-filter mapping.
import {
  state, K_ME, ME_VER, DIMS, DIM_BY_ST, lsGet, lsSet, dimText, payRangeText, isGuestSession,
} from './state.js';
import { $, $$, esc, toast, syncSearchUI } from './ui.js';
import { t, onLocaleChange } from './i18n-mod.js';
import { syncVisaUI, clearFilters, applyServerFilters } from './filters.js';
import { renderJobs } from './jobs.js';
import { openFm, closeFm } from './resume.js';
import { upRun, upShowDone, syncMeCard } from './me-upload.js';

const ME_EMPTY = {
  av: '', name: '', mail: '', school: '', major: '', cohort: '', visa: '', loc: '', type: '',
  roles: [], stack: [], salary: '', modePref: '', metrics: false, fields: 0, atsRuns: 0, upd: '',
};

const CC_RULES = [
  [/hong ?kong|香港/i, 'HK'],
  [/[纽紐][约約]|new york|[湾灣][区區]|bay area|san francisco|[旧舊]金山|seattle|austin|boston|los angeles|usa|u\.s\.|united states|美[国國]|加州|西雅[图圖]/i, 'US'],
  [/多[伦倫]多|toronto|vancouver|[温溫]哥[华華]|canada|加拿大/i, 'CA'],
  [/london|[伦倫]敦|united kingdom|\buk\b|英[国國]/i, 'GB'],
  [/singapore|新加坡/i, 'SG'],
  [/tokyo|[东東]京|japan|日本/i, 'JP'],
  [/berlin|munich|germany|德[国國]/i, 'DE'],
  [/sydney|melbourne|australia|雪梨|墨[尔爾]本|澳洲|澳大利[亚亞]/i, 'AU'],
  [/taipei|[台臺]北|taiwan|[台臺][湾灣]/i, 'TW'],
  [/bangalore|bengaluru|india|印度/i, 'IN'],
  [/shanghai|beijing|shenzhen|hangzhou|上海|北京|深圳|杭州|中[国國]/i, 'CN'],
];

const ME_FIELDS = {
  meName: 'name', meSchool: 'school', meMajor: 'major', meCohort: 'cohort',
  meVisa: 'visa', meLoc: 'loc', meType: 'type', meSalary: 'salary', meModePref: 'modePref',
};

function initMeState() {
  let ms = lsGet(K_ME, null);
  if (!ms) {
    ms = { parsed: false, ver: ME_VER };
  } else if (ms.parsed && ms.ver !== ME_VER) {
    ms = { parsed: false, ver: ME_VER };
    lsSet(K_ME, ms);
  } else if (ms.ver !== ME_VER) {
    ms.ver = ME_VER;
    lsSet(K_ME, ms);
  }
  state.meState = ms;
}
initMeState();

function displayUpdText(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s === '__from_resume__' || /^(来自[简簡][历歷]|來自履[歷历]|from\s+resume)$/i.test(s)) {
    return t('me.fromResume');
  }
  if (s === '__just_updated__' || /^(刚刚从[简簡][历歷]更新|剛剛從履[歷历]更新|just\s+updated\s+from\s+resume)$/i.test(s)) {
    return t('me.justUpdatedFromResume');
  }
  return s;
}

function isAnyModePref(v) {
  return /^(any|不限|都可以)$/i.test(String(v || '').trim());
}

function displayFieldValue(k, v) {
  if (!v) return '';
  if (k === 'modePref') {
    if (isAnyModePref(v)) return t('me.modeAny');
    const code = normMode(v);
    if (code === 'remote') return t('me.modeRemote');
    if (code === 'hybrid') return t('me.modeHybrid');
    if (code === 'onsite') return t('me.modeOnsite');
  }
  return v;
}

export function saveParsedProfile(name, r, upd) {
  state.meState = {
    parsed: true, ver: ME_VER, name, at: Date.now(),
    fields: {
      name: r.name || '', mail: r.mail || '', school: r.school || '', major: r.major || '',
      cohort: r.cohort || '', visa: r.visa || '', loc: r.loc || '', type: r.type || '', salary: '',
    },
    roles: (r.roles || []).slice(),
    stack: (r.stack || []).slice(),
    fieldsCount: (r.fieldsCount != null ? r.fieldsCount : r.count) || 0,
    upd,
  };
  lsSet(K_ME, state.meState);
}

export function applyBridgeProfile() {
  if (!(window.LXR && window.LXR.meProfile && !state.meState.parsed)) return false;
  const p = window.LXR.meProfile;
  saveParsedProfile(p.name || t('me.defaultResumeName'), p, p.upd || '__from_resume__');
  return true;
}

if (applyBridgeProfile()) state.bridgeApplied.profile = true;

function avatarOf(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (/[\u4e00-\u9fa5]/.test(s)) return s.charAt(0);
  return s.charAt(0).toUpperCase();
}

function ccOf(loc) {
  const s = String(loc || '');
  for (let i = 0; i < CC_RULES.length; i++) {
    if (CC_RULES[i][0].test(s)) return CC_RULES[i][1];
  }
  return 'US';
}

function gapsOf(d) {
  const g = [];
  if (!d.salary) g.push({ t: t('me.gapSalary'), w: t('me.gapSalaryWhy'), k: 'salary' });
  if (!d.modePref) g.push({ t: t('me.gapMode'), w: t('me.gapModeWhy'), k: 'modePref' });
  if (!d.metrics) g.push({ t: t('me.gapMetrics'), w: t('me.gapMetricsWhy'), k: 'metrics' });
  return g;
}

export function meData() {
  const ms = state.meState || {};
  const d = {};
  for (const k in ME_EMPTY) { if (Object.prototype.hasOwnProperty.call(ME_EMPTY, k)) d[k] = ME_EMPTY[k]; }
  if (ms.roles && ms.roles.length) d.roles = ms.roles.slice();
  if (ms.stack && ms.stack.length) d.stack = ms.stack.slice();
  const ed = ms.fields || {};
  for (const k in ed) { if (Object.prototype.hasOwnProperty.call(ed, k)) d[k] = ed[k]; }
  if (ms.fieldsCount) d.fields = ms.fieldsCount;
  if (ms.upd) d.upd = displayUpdText(ms.upd);
  d.salary = d.salary || '';
  d.modePref = d.modePref || '';
  d.av = avatarOf(d.name) || d.av;
  d.cc = ccOf(d.loc);
  d.atsRuns = 0;
  Object.keys(state.realAts || {}).forEach(() => { d.atsRuns++; });
  state.que.ats.forEach((x) => { if (x.s === 'done') d.atsRuns++; });
  d.mockRuns = 0;
  state.que.mock.forEach((x) => { if (x.s === 'done') d.mockRuns++; });
  d.gaps = gapsOf(d);
  const filled = !!(d.name || d.mail || d.school || d.major || d.cohort || d.visa || d.loc || d.type
    || (d.roles && d.roles.length) || (d.stack && d.stack.length));
  d.pct = filled ? Math.max(60, 100 - d.gaps.length * 7 - (d.gaps.length ? 1 : 0)) : 0;
  d.filled = filled;
  return d;
}

function chipsHTML(list, kind) {
  const out = list.map((item, i) => (
    '<span class="mtag rem">' + esc(item)
    + '<button class="x" data-rm="' + kind + '" data-i="' + i + '" aria-label="' + esc(t('me.removeAria')) + '">×</button></span>'
  )).join('');
  return out + '<button class="mtag add" data-add="' + kind + '">' + esc(t('me.addChip')) + '</button>';
}

export function paintMe() {
  const d = meData();
  const signedIn = !isGuestSession();
  const session = window.LXR && typeof window.LXR.readSession === 'function' ? window.LXR.readSession() : null;
  const loginMail = (session && session.user && session.user.email)
    || (window.LXR && window.LXR.profile && window.LXR.profile.email)
    || '';
  const mail = d.mail || loginMail;
  const meAv = $('#meAv'); if (meAv) meAv.textContent = d.av;
  const meMail = $('#meMail'); if (meMail) meMail.textContent = mail;
  const mailTag = $('#meMailTag'); if (mailTag) mailTag.hidden = !(signedIn && mail);
  const setMail = $('#setMail');
  if (setMail) setMail.textContent = signedIn ? (loginMail || d.mail || t('me.signedIn')) : t('me.guestMode');
  const setAuthTitle = $('#setAuthTitle');
  const setAuthDesc = $('#setAuthDesc');
  const btnLogout = $('#btnLogout');
  const guestBar = $('#guestBar');
  if (guestBar) guestBar.hidden = signedIn;
  if (setAuthTitle) setAuthTitle.textContent = signedIn ? t('me.signOut') : t('me.signInUp');
  if (setAuthDesc) {
    setAuthDesc.textContent = signedIn ? t('me.signOutDesc') : t('me.signInUpDesc');
  }
  if (btnLogout) btnLogout.textContent = signedIn ? t('me.signOut') : t('me.goSignIn');
  const emptyHint = $('#meEmptyHint'); if (emptyHint) emptyHint.hidden = d.filled;
  Object.keys(ME_FIELDS).forEach((id) => {
    const el = document.getElementById(id); if (!el) return;
    if (el.getAttribute('data-editing') === '1') return;
    const fieldKey = ME_FIELDS[id];
    const rawVal = d[fieldKey];
    const shown = displayFieldValue(fieldKey, rawVal);
    el.textContent = shown || t('me.notFilled');
    el.classList.toggle('is-empty', !rawVal);
    el.title = rawVal ? t('me.clickToEdit') : t('me.clickToFill');
  });
  const meRoles = $('#meRoles'); if (meRoles) meRoles.innerHTML = chipsHTML(d.roles, 'roles');
  const meStack = $('#meStack'); if (meStack) meStack.innerHTML = chipsHTML(d.stack, 'stack');
  const mePct = $('#mePct'); if (mePct) mePct.textContent = d.pct + '%';
  const meGapHint = $('#meGapHint');
  const meGaps = $('#meGaps');
  if (d.gaps.length) {
    if (meGapHint) meGapHint.textContent = t('me.gapHint', { count: d.gaps.length, boost: d.gaps.length * 2 });
    if (meGaps) {
      meGaps.innerHTML = d.gaps.map((g) => (
        '<li><i class="bar2"></i><span>' + esc(g.t) + '</span><span class="why">' + esc(g.w)
        + '</span><a class="go" href="#" data-gap="' + esc(g.k) + '">' + esc(t('me.gapFix')) + '</a></li>'
      )).join('');
    }
  } else {
    if (meGapHint) meGapHint.textContent = t('me.gapAllSetHint');
    if (meGaps) meGaps.innerHTML = '<li class="allset">' + esc(t('me.gapAllSetItem')) + '</li>';
  }
  const ring = $('#meRing');
  if (ring) ring.setAttribute('stroke-dashoffset', (138.2 * (1 - d.pct / 100)).toFixed(1));
  const flowAts = $('#meFlowAts'); if (flowAts) flowAts.textContent = d.fields;
  const flowMock = $('#meFlowMock'); if (flowMock) flowMock.textContent = d.mockRuns;
  const pillMock = $('#mePillMock'); if (pillMock) pillMock.textContent = 'MOCK ' + d.mockRuns + '×';
  const pillAts = $('#mePillAts'); if (pillAts) pillAts.textContent = 'ATS ' + d.atsRuns + '×';
  const meUpd = $('#meUpd'); if (meUpd) meUpd.textContent = d.upd;
  const flowJobs = $('#meFlowJobs'); if (flowJobs) flowJobs.textContent = state.jobs.length;
  const su = $('.suser');
  if (su) {
    const av = su.querySelector('.av'), nm = su.querySelector('.nm'), em = su.querySelector('.em');
    if (!signedIn && !d.name && !mail) {
      if (av) av.textContent = t('me.guestAv');
      if (nm) nm.textContent = t('me.guestName');
      if (em) em.textContent = t('me.guestHint');
    } else {
      if (av) av.textContent = d.av;
      if (nm) nm.textContent = d.name || (signedIn ? t('me.signedInUser') : t('me.notFilled'));
      if (em) em.textContent = mail || t('me.noResumeYet');
    }
  }
}

function normSalary(v) {
  const m = String(v).replace(/[, ]/g, '').match(/^\$?(\d+(?:\.\d+)?)[kK]?$/);
  return m ? '$' + Math.round(parseFloat(m[1])) + 'K / yr' : v;
}

function normModePref(v) {
  const s = String(v).toLowerCase();
  if (/remote|[远遠][程端]/.test(s)) return 'Remote';
  if (/hybrid|混合/.test(s)) return 'Hybrid';
  if (/onsite|on-site|office|坐班|[现現][场場]|[线線]下/.test(s)) return 'Onsite';
  if (/any|不限|都可以/.test(s)) return 'Any';
  return v;
}

function normMode(s) {
  const raw = String(s || '').toLowerCase();
  if (/remote|[远遠][程端]/.test(raw)) return 'remote';
  if (/hybrid|混合/.test(raw)) return 'hybrid';
  if (/onsite|on-site|office|坐班|[现現][场場]|[线線]下/.test(raw)) return 'onsite';
  return '';
}

function salaryK(s) {
  if (!s) return 0;
  const m = String(s).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!n) return 0;
  return n < 1000 ? Math.round(n) : Math.round(n / 1000);
}

function setMeField(k, v) {
  if (k === 'salary') v = normSalary(v);
  if (k === 'modePref') v = normModePref(v);
  state.meState.fields = state.meState.fields || {};
  if (v) state.meState.fields[k] = v; else delete state.meState.fields[k];
  lsSet(K_ME, state.meState);
  paintMe();
  const S = state.S;
  if (S.auto) {
    const d = meData();
    if (k === 'salary') S.payMin = salaryK(d.salary);
    if (k === 'modePref') {
      const mCode = (d.modePref && !isAnyModePref(d.modePref)) ? normMode(d.modePref) : '';
      S.mode = mCode ? [mCode] : [];
    }
    if (k === 'loc') { S.country = d.cc ? [d.cc] : []; S.continent = []; }
    applyServerFilters();
  }
}

function startFieldEdit(el) {
  if (!el || el.getAttribute('data-editing') === '1') return;
  const k = el.getAttribute('data-edit'), d = meData();
  const cur = displayFieldValue(k, d[k] || '');
  const hint = k === 'salary'
    ? t('me.editSalaryPh')
    : k === 'modePref' ? t('me.editModePh') : t('me.notFilled');
  const box = document.createElement('input');
  box.type = 'text';
  box.className = 'finline';
  box.value = cur;
  box.placeholder = hint;
  box.setAttribute('aria-label', t('me.editFieldAria'));
  el.setAttribute('data-editing', '1');
  el.textContent = '';
  el.appendChild(box);
  box.focus(); box.select();
  let closed = false;
  function fin(save) {
    if (closed) return;
    closed = true;
    const v = box.value.trim();
    el.removeAttribute('data-editing');
    if (save && v !== cur) setMeField(k, v);
    else paintMe();
  }
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); fin(true); }
    else if (e.key === 'Escape') { e.preventDefault(); fin(false); }
  });
  box.addEventListener('blur', () => { fin(true); });
}

export function fnFromRoles(roles) {
  const out = [];
  (roles || []).forEach((r) => {
    const s = String(r).toLowerCase();
    let f;
    if (/data|analytic|\bbi\b|warehouse/.test(s)) f = 'data';
    else if (/machine learning|\bml\b|\bai\b|research|nlp|vision/.test(s)) f = 'engineering';
    else if (/product|design|\bux\b|\bui\b/.test(s)) f = 'product_design';
    else if (/market|growth|brand|seo/.test(s)) f = 'marketing';
    else if (/sales|account executive|business development/.test(s)) f = 'sales';
    else if (/operation|supply chain|logistic/.test(s)) f = 'operations';
    else if (/financ|account|audit|tax/.test(s)) f = 'finance';
    else if (/legal|law|compliance/.test(s)) f = 'legal';
    else if (/human resource|\bhr\b|recruit|talent/.test(s)) f = 'hr';
    else f = 'engineering';
    if (out.indexOf(f) < 0) out.push(f);
  });
  return out;
}

function shortFilterText() {
  const S = state.S, p = [];
  if (S.country.length) {
    const first = dimText(DIM_BY_ST.country, S.country[0]);
    p.push(S.country.length > 1 ? t('me.filterMore', { label: first, n: S.country.length - 1 }) : first);
  }
  if (S.func.length) {
    const first = dimText(DIM_BY_ST.func, S.func[0]);
    p.push(S.func.length > 1 ? t('me.filterMore', { label: first, n: S.func.length - 1 }) : first);
  }
  if (S.payMin || S.payMax) p.push(payRangeText());
  return p.join(' · ');
}

export function applyResumeFilters(d, silent) {
  const S = state.S, FL = state.fl;
  S.q = ''; const qi = $('#q'); if (qi) qi.value = '';
  syncSearchUI();
  S.tab = 'all'; S.sort = 'rec'; S.page = 1;
  DIMS.forEach((x) => { S[x.st] = x.multi ? [] : ''; });
  S.country = d.cc ? [d.cc] : [];
  S.func = fnFromRoles(d.roles);
  // Decision D3: stop applying imprecise direction buckets on resume auto-filter.
  S.dir = [];
  const modeCode = (d.modePref && !isAnyModePref(d.modePref)) ? normMode(d.modePref) : '';
  S.mode = modeCode ? [modeCode] : [];
  S.skills = (d.stack || []).filter((s) => FL.skills[s]).slice(0, 3);
  S.payMin = salaryK(d.salary); S.payMax = 0;
  S.countryLoose = false;
  S.auto = true;
  syncVisaUI();
  applyServerFilters();
  if (!silent) {
    const summary = shortFilterText();
    toast(summary ? t('me.toastFilterApplied', { summary }) : t('me.toastFilterAppliedPlain'));
  }
}

function askAddTag(kind) {
  const d = meData();
  const isStack = kind === 'stack';
  openFm({
    badge: isStack ? t('me.tagStack') : t('me.tagRole'),
    title: isStack ? t('me.addStackTitle') : t('me.addRoleTitle'),
    note: t('me.addTagNote'),
    body: '<input class="fmin" id="fmInput" placeholder="' + esc(isStack ? t('me.addStackPh') : t('me.addRolePh')) + '">',
    okText: t('me.addBtn'),
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast(t('res.toastNameEmpty')); return; }
      const arr = isStack ? d.stack : d.roles;
      if (arr.some((x) => x.toLowerCase() === v.toLowerCase())) { toast(t('me.toastTagDup')); return; }
      arr.push(v);
      state.meState[isStack ? 'stack' : 'roles'] = arr;
      lsSet(K_ME, state.meState);
      closeFm(); paintMe();
      toast(t('me.toastTagAdded', { name: v }));
    },
  });
}

function meChipsClick(e) {
  const add = e.target.closest('[data-add]');
  if (add) { askAddTag(add.getAttribute('data-add')); return; }
  const rm = e.target.closest('[data-rm]');
  if (!rm) return;
  const kind = rm.getAttribute('data-rm'), i = +rm.getAttribute('data-i');
  const d = meData();
  const arr = kind === 'stack' ? d.stack : d.roles;
  const name = arr[i];
  if (!name) return;
  arr.splice(i, 1);
  state.meState[kind] = arr;
  lsSet(K_ME, state.meState);
  paintMe();
  toast(t('me.toastTagRemoved', { name }));
}

export function initMe() {
  paintMe();
  if (state.meState.parsed) {
    const nm = state.meState.name || t('res.modalBadgeDefault');
    const ex = /\.docx$/i.test(nm) ? 'DOCX' : (/\.doc$/i.test(nm) ? 'DOC' : 'PDF');
    upShowDone(nm, ex, '', state.meState.fieldsCount || 0, false);
  }
  $('#upPick').addEventListener('click', () => { $('#upFile').click(); });
  $('#upFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) upRun(f.name, f);
    e.target.value = '';
  });
  $('#upReset').addEventListener('click', () => {
    state.meState = { parsed: false, ver: ME_VER };
    lsSet(K_ME, state.meState);
    $('#upDone').hidden = true;
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    if (state.S.auto) clearFilters();
    if (state.S.sort === 'match') state.S.sort = 'new';
    renderJobs();
    paintMe();
    toast(t('me.toastProfileReset'));
  });
  const card = $('#upCard');
  ['dragenter', 'dragover'].forEach((ev) => {
    card.addEventListener(ev, (e) => { e.preventDefault(); card.classList.add('drop'); });
  });
  ['dragleave', 'dragend'].forEach((ev) => {
    card.addEventListener(ev, (e) => { e.preventDefault(); card.classList.remove('drop'); });
  });
  card.addEventListener('drop', (e) => {
    e.preventDefault(); card.classList.remove('drop');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) upRun(f.name, f);
  });
  $('#meRoles').addEventListener('click', meChipsClick);
  $('#meStack').addEventListener('click', meChipsClick);
  $$('#v-me [data-edit]').forEach((el) => {
    el.addEventListener('click', () => { startFieldEdit(el); });
  });
  $('#meGaps').addEventListener('click', (e) => {
    const gap = e.target.closest('[data-gap]');
    if (!gap) return;
    e.preventDefault();
    const k = gap.getAttribute('data-gap');
    if (k === 'metrics') {
      openFm({
        badge: t('me.metricsBadge'),
        title: t('me.metricsTitle'),
        note: t('me.metricsNote'),
        body: '<input class="fmin" id="fmInput" placeholder="' + esc(t('me.metricsPh')) + '">',
        okText: t('res.save'),
        onOk(v) {
          v = (v || '').trim();
          if (!v) { toast(t('me.metricsReq')); return; }
          state.meState.fields = state.meState.fields || {};
          state.meState.fields.metrics = true;
          state.meState.fields.metricText = v;
          lsSet(K_ME, state.meState);
          closeFm(); paintMe();
          toast(t('me.metricsSaved'));
        },
      });
      return;
    }
    const el = document.querySelector('#v-me [data-edit="' + k + '"]');
    if (el) {
      startFieldEdit(el);
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  });
}

onLocaleChange(() => {
  paintMe();
});

export { upRun, syncMeCard };
