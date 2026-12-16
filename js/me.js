// Candidate profile state, inline editing, gap actions, and resume-to-filter mapping.
import {
  state, K_ME, ME_VER, DIMS, DIM_BY_ST, lsGet, lsSet, dimText, payRangeText, isGuestSession,
} from './state.js';
import { $, $$, esc, toast, syncSearchUI } from './ui.js';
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
  [/纽约|new york|湾区|bay area|san francisco|seattle|austin|boston|los angeles|usa|u\.s\.|united states|美国|加州|西雅图/i, 'US'],
  [/多伦多|toronto|vancouver|温哥华|canada|加拿大/i, 'CA'],
  [/london|伦敦|united kingdom|\buk\b|英国/i, 'GB'],
  [/singapore|新加坡/i, 'SG'],
  [/tokyo|东京|japan|日本/i, 'JP'],
  [/berlin|munich|germany|德国/i, 'DE'],
  [/sydney|melbourne|australia|澳洲|澳大利亚/i, 'AU'],
  [/taipei|台北|taiwan|台湾/i, 'TW'],
  [/bangalore|bengaluru|india|印度/i, 'IN'],
  [/shanghai|beijing|shenzhen|hangzhou|上海|北京|深圳|杭州|中国/i, 'CN'],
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
  saveParsedProfile(p.name || '我的简历', p, p.upd || '来自简历');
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
  if (!d.salary) g.push({ t: '期望薪资', w: '推荐排序', k: 'salary' });
  if (!d.modePref) g.push({ t: '工作方式', w: '筛选预填', k: 'modePref' });
  if (!d.metrics) g.push({ t: '项目指标', w: 'ATS 打分项', k: 'metrics' });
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
  if (ms.upd) d.upd = ms.upd;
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
  const out = list.map((t, i) => (
    '<span class="mtag rem">' + esc(t)
    + '<button class="x" data-rm="' + kind + '" data-i="' + i + '" aria-label="移除">×</button></span>'
  )).join('');
  return out + '<button class="mtag add" data-add="' + kind + '">+ 添加</button>';
}

export function paintMe() {
  const d = meData();
  const signedIn = !isGuestSession();
  const session = window.LXR && typeof window.LXR.readSession === 'function' ? window.LXR.readSession() : null;
  const loginMail = (session && session.user && session.user.email)
    || (window.LXR && window.LXR.profile && window.LXR.profile.email)
    || '';
  const mail = d.mail || loginMail;
  $('#meAv').textContent = d.av;
  $('#meMail').textContent = mail;
  const mailTag = $('#meMailTag'); if (mailTag) mailTag.hidden = !(signedIn && mail);
  const setMail = $('#setMail');
  if (setMail) setMail.textContent = signedIn ? (loginMail || d.mail || '已登录') : '当前为游客模式';
  const setAuthTitle = $('#setAuthTitle');
  const setAuthDesc = $('#setAuthDesc');
  const btnLogout = $('#btnLogout');
  const guestBar = $('#guestBar');
  if (guestBar) guestBar.hidden = signedIn;
  if (setAuthTitle) setAuthTitle.textContent = signedIn ? '退出登录' : '登录 / 注册';
  if (setAuthDesc) {
    setAuthDesc.textContent = signedIn
      ? '退出将清除本机登录态与个人缓存'
      : '登录后可跨设备同步简历、收藏与优化记录';
  }
  if (btnLogout) btnLogout.textContent = signedIn ? '退出登录' : '去登录';
  const emptyHint = $('#meEmptyHint'); if (emptyHint) emptyHint.hidden = d.filled;
  Object.keys(ME_FIELDS).forEach((id) => {
    const el = document.getElementById(id); if (!el) return;
    if (el.getAttribute('data-editing') === '1') return;
    const v = d[ME_FIELDS[id]];
    el.textContent = v || '未填写';
    el.classList.toggle('is-empty', !v);
    el.title = v ? '点击修改' : '点击填写';
  });
  $('#meRoles').innerHTML = chipsHTML(d.roles, 'roles');
  $('#meStack').innerHTML = chipsHTML(d.stack, 'stack');
  $('#mePct').textContent = d.pct + '%';
  if (d.gaps.length) {
    $('#meGapHint').textContent = '还差 ' + d.gaps.length + ' 项 · 补齐后 ATS 评分预计 +' + (d.gaps.length * 2);
    $('#meGaps').innerHTML = d.gaps.map((g) => (
      '<li><i class="bar2"></i><span>' + esc(g.t) + '</span><span class="why">' + esc(g.w)
      + '</span><a class="go" href="#" data-gap="' + esc(g.k) + '">去补</a></li>'
    )).join('');
  } else {
    $('#meGapHint').textContent = '资料齐了，推荐与出题都按这一版走';
    $('#meGaps').innerHTML = '<li class="allset">没有缺口了，ATS 与 Mock 都会用这一版</li>';
  }
  const ring = $('#meRing');
  if (ring) ring.setAttribute('stroke-dashoffset', (138.2 * (1 - d.pct / 100)).toFixed(1));
  $('#meFlowAts').textContent = d.fields;
  const flowMock = $('#meFlowMock'); if (flowMock) flowMock.textContent = d.mockRuns;
  const pillMock = $('#mePillMock'); if (pillMock) pillMock.textContent = 'MOCK ' + d.mockRuns + '×';
  $('#mePillAts').textContent = 'ATS ' + d.atsRuns + '×';
  $('#meUpd').textContent = d.upd;
  $('#meFlowJobs').textContent = state.jobs.length;
  const su = $('.suser');
  if (su) {
    const av = su.querySelector('.av'), nm = su.querySelector('.nm'), em = su.querySelector('.em');
    if (!signedIn && !d.name && !mail) {
      if (av) av.textContent = '游';
      if (nm) nm.textContent = '未登录';
      if (em) em.textContent = '点击登录同步数据';
    } else {
      if (av) av.textContent = d.av;
      if (nm) nm.textContent = d.name || (signedIn ? '已登录用户' : '未填写');
      if (em) em.textContent = mail || '还没有简历';
    }
  }
}

function normSalary(v) {
  const m = String(v).replace(/[, ]/g, '').match(/^\$?(\d+(?:\.\d+)?)[kK]?$/);
  return m ? '$' + Math.round(parseFloat(m[1])) + 'K / yr' : v;
}

function normModePref(v) {
  const t = String(v).toLowerCase();
  if (/remote|远程/.test(t)) return 'Remote';
  if (/hybrid|混合/.test(t)) return 'Hybrid';
  if (/onsite|on-site|office|坐班|现场/.test(t)) return 'Onsite';
  if (/any|不限|都可以/.test(t)) return '不限';
  return v;
}

function normMode(s) {
  const t = String(s || '').toLowerCase();
  if (/remote|远程/.test(t)) return 'remote';
  if (/hybrid|混合/.test(t)) return 'hybrid';
  if (/onsite|on-site|office|坐班|现场/.test(t)) return 'onsite';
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
    if (k === 'modePref') S.mode = (d.modePref && d.modePref !== '不限' && normMode(d.modePref)) ? [normMode(d.modePref)] : [];
    if (k === 'loc') { S.country = d.cc ? [d.cc] : []; S.continent = []; }
    applyServerFilters();
  }
}

function startFieldEdit(el) {
  if (!el || el.getAttribute('data-editing') === '1') return;
  const k = el.getAttribute('data-edit'), d = meData(), cur = d[k] || '';
  const hint = k === 'salary' ? '例如 120 或 $120K / yr'
    : k === 'modePref' ? 'Remote / Hybrid / Onsite / 不限' : '未填写';
  const box = document.createElement('input');
  box.type = 'text';
  box.className = 'finline';
  box.value = cur;
  box.placeholder = hint;
  box.setAttribute('aria-label', '编辑' + (el.getAttribute('title') || ''));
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
    const t = String(r).toLowerCase();
    let f;
    if (/data|analytic|\bbi\b|warehouse/.test(t)) f = 'data';
    else if (/machine learning|\bml\b|\bai\b|research|nlp|vision/.test(t)) f = 'engineering';
    else if (/product|design|\bux\b|\bui\b/.test(t)) f = 'product_design';
    else if (/market|growth|brand|seo/.test(t)) f = 'marketing';
    else if (/sales|account executive|business development/.test(t)) f = 'sales';
    else if (/operation|supply chain|logistic/.test(t)) f = 'operations';
    else if (/financ|account|audit|tax/.test(t)) f = 'finance';
    else if (/legal|law|compliance/.test(t)) f = 'legal';
    else if (/human resource|\bhr\b|recruit|talent/.test(t)) f = 'hr';
    else f = 'engineering';
    if (out.indexOf(f) < 0) out.push(f);
  });
  return out;
}

function shortFilterText() {
  const S = state.S, p = [];
  if (S.country.length) p.push(dimText(DIM_BY_ST.country, S.country[0]) + (S.country.length > 1 ? ' 等' : ''));
  if (S.func.length) p.push(dimText(DIM_BY_ST.func, S.func[0]) + (S.func.length > 1 ? ' 等' : ''));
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
  S.mode = (d.modePref && d.modePref !== '不限' && normMode(d.modePref)) ? [normMode(d.modePref)] : [];
  S.skills = (d.stack || []).filter((s) => FL.skills[s]).slice(0, 3);
  S.payMin = salaryK(d.salary); S.payMax = 0;
  S.countryLoose = false;
  S.auto = true;
  syncVisaUI();
  applyServerFilters();
  if (!silent) toast('已按简历设定筛选：' + shortFilterText());
}

function askAddTag(kind) {
  const d = meData();
  const isStack = kind === 'stack';
  openFm({
    badge: isStack ? '技术栈' : '目标岗位',
    title: isStack ? '加一个技术栈' : '加一个目标岗位',
    note: 'ATS 匹配和 Mock 出题都会读这一项。',
    body: '<input class="fmin" id="fmInput" placeholder="' + (isStack ? '例如 Go / Spark' : '例如 Backend Engineer') + '">',
    okText: '添加',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('名字不能为空'); return; }
      const arr = isStack ? d.stack : d.roles;
      if (arr.some((x) => x.toLowerCase() === v.toLowerCase())) { toast('已经在列表里了'); return; }
      arr.push(v);
      state.meState[isStack ? 'stack' : 'roles'] = arr;
      lsSet(K_ME, state.meState);
      closeFm(); paintMe();
      toast('已添加「' + v + '」');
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
  toast('已移除「' + name + '」');
}

export function initMe() {
  paintMe();
  if (state.meState.parsed) {
    const nm = state.meState.name || '简历';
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
    toast('已还原到上传前的资料');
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
        badge: 'ATS 打分项',
        title: '补一条能量化的项目指标',
        note: '带数字的描述在 ATS 里权重更高，写一条就够。',
        body: '<input class="fmin" id="fmInput" placeholder="例如 把 p95 延迟从 820ms 降到 210ms">',
        okText: '保存',
        onOk(v) {
          v = (v || '').trim();
          if (!v) { toast('先写一句再保存'); return; }
          state.meState.fields = state.meState.fields || {};
          state.meState.fields.metrics = true;
          state.meState.fields.metricText = v;
          lsSet(K_ME, state.meState);
          closeFm(); paintMe();
          toast('已记录，ATS 评分 +2');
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

export { upRun, syncMeCard };
