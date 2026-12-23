// AI Mock 面试台（2026-12-14 重做）：确认简历/目标岗位、选择模式与语言、设备自检、开始面试，
// 以及「历史模拟记录」里的服务端面试报告。
// 布局对齐设计稿：页头三枚状态胶囊 + 三列配置卡 + 全宽开始按钮 + 记录卡。
import { hooks, confirmedResumeId, findJob, isGuestSession, lookupCompanyLogo, rememberCompanyLogo, state } from './state.js';
import { $, esc, companyMonogram, companyTone, toast } from './ui.js';
import { selectHTML } from './select.js';
import { qItemOf, resolveJobId, markJobOffline } from './queue.js';
import {
  listAudioInputDevices,
  getPreferredMicDeviceId,
  setPreferredMicDeviceId,
  openMicStream,
  createMediaStreamAudioContext,
} from './mock-audio.js';
import { applyAdaptiveMicGain } from './mock-pcm.js';
import { t, isEn, fmtNum, onLocaleChange } from './i18n-mod.js';

const UNKNOWN_CO_ZH = '\u672a\u77e5\u516c\u53f8';

const SV = (body, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' + (extra || '') + '>' + body + '</svg>';
const ICON = {
  chev: SV('<path d="m6 9 6 6 6-6"/>'),
  file: SV('<path d="M14.2 3.2H7.4a2.2 2.2 0 0 0-2.2 2.2v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14.2 3.2v5.4h4.6"/>'),
  star: SV('<path d="m12 4.2 2.5 5 5.5.8-4 3.9.95 5.5L12 16.8l-4.95 2.6.95-5.5-4-3.9 5.5-.8Z"/>'),
  folder: SV('<path d="M3.4 7.6a2 2 0 0 1 2-2h3.3l2 2.2h5.9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2Z"/>'),
  build: SV('<path d="M4.2 20.2h15.6M5.6 20.2V9.4h12.8v10.8"/><path d="M4.4 9.4 12 4.2l7.6 5.2"/><path d="M9.6 20.2v-5.6h4.8v5.6"/>'),
  target: SV('<circle cx="12" cy="12" r="7.4"/><circle cx="12" cy="12" r="3"/><path d="M12 2.4v2.4M12 19.2v2.4M2.4 12h2.4M19.2 12h2.4"/>'),
  trophy: SV('<path d="M8 4.4h8v4.2a4 4 0 0 1-8 0Z"/><path d="M8 5.6H5.2v1.6a3 3 0 0 0 3 3M16 5.6h2.8v1.6a3 3 0 0 1-3 3"/><path d="M12 12.6v3.2M9.2 19.6h5.6M10 19.6l.4-3.8h3.2l.4 3.8"/>'),
  timer: SV('<circle cx="12" cy="13.2" r="6.6"/><path d="M12 9.8v3.6l2.2 1.4"/><path d="M9.6 3.4h4.8"/>'),
  globe: SV('<circle cx="12" cy="12" r="8.2"/><path d="M3.8 12h16.4"/><path d="M12 3.8c2.2 2.4 3.4 5.2 3.4 8.2s-1.2 5.8-3.4 8.2c-2.2-2.4-3.4-5.2-3.4-8.2s1.2-5.8 3.4-8.2Z"/>'),
  compass: SV('<circle cx="12" cy="12" r="8.2"/><path d="m14.9 9.1-1.6 4.2-4.2 1.6 1.6-4.2Z"/>'),
  cam: SV('<rect x="3.2" y="6.4" width="12.2" height="11.2" rx="2.4"/><path d="m15.4 11.2 5-2.8v7.2l-5-2.8Z"/>'),
  mic: SV('<rect x="9" y="2.8" width="6" height="10.4" rx="3"/><path d="M6 11.2a6 6 0 0 0 12 0"/><path d="M12 17.2v3.4M9 20.6h6"/>'),
  bulb: SV('<path d="M12 3.6a5.4 5.4 0 0 1 3.2 9.7c-.6.5-.9 1.1-.9 1.8v.6H9.7v-.6c0-.7-.3-1.3-.9-1.8A5.4 5.4 0 0 1 12 3.6Z"/><path d="M9.9 18.6h4.2M10.5 20.8h3"/>'),
  micWave: SV('<path d="M4.6 10.6v2.8M7.8 8.2v7.6M11 5.6v12.8M14.2 8.2v7.6M17.4 10.6v2.8M20.2 11.6v.8" stroke-width="2.1"/>'),
  spark: SV('<path d="m12 3.4 1.8 4.9 4.9 1.8-4.9 1.8-1.8 4.9-1.8-4.9-4.9-1.8 4.9-1.8Z"/>'),
};

const ms = {
  loaded: false, loading: false, tab: 'favorites', entrySource: 'queue', favorites: [], companies: [],
  companyLogos: {},
  selectedCompany: '', companyJobs: [], loadingCompanyJobs: false, selectedJob: null,
  resumeId: '', optimizationId: '', manualResumePickJobKey: '',
  mode: 'single', totalRounds: 3, language: isEn() ? 'en' : 'zh', languageTouched: false, interviewType: 'mixed',
  dna: null, dnaLoading: false, dnaCompany: '', micState: 'idle', micErrorKey: '', micError: '',
  micDevices: [], micDeviceId: getPreferredMicDeviceId(), micDeviceLabel: '', micHeardSpeech: false,
  vadReady: false, micLevel: 0, camOn: false, camLabel: '', camErrorKey: '', camError: '',
  history: [], historyLoaded: false, menu: '', detailOpen: false,
};

function mergeCompanyLogos(map) {
  if (!map || typeof map !== 'object') return;
  Object.keys(map).forEach((name) => {
    const entry = map[name];
    if (!entry) return;
    const src = typeof entry === 'string' ? entry : (entry.logo_url || entry.logo || '');
    const fb = typeof entry === 'object' ? (entry.logo_fallback_url || entry.logoFallback || '') : '';
    if (src || fb) {
      ms.companyLogos[name] = { src: String(src || ''), fb: String(fb || '') };
      rememberCompanyLogo(name, src, fb);
    }
  });
}

function logoEntryFor(company, job) {
  const co = String(company || (job && (job.company || job.c)) || '').trim();
  if (job) {
    const jSrc = String(job.logo_url || job.logo || '').trim();
    const jFb = String(job.logo_fallback_url || job.logoFallback || '').trim();
    if (jSrc || jFb) return { src: jSrc, fb: jFb };
  }
  if (co && ms.companyLogos[co]) return ms.companyLogos[co];
  if (co) {
    const cached = lookupCompanyLogo(co);
    if (cached.src || cached.fb) return cached;
  }
  return { src: '', fb: '' };
}

function companyAvatarHTML(company, extraClass, job) {
  const co = String(company || '').trim();
  const mono = companyMonogram(co || '?');
  const tone = companyTone(co || '');
  const { src, fb } = logoEntryFor(co, job);
  return '<span class="ms-co-logo ' + (extraClass || '') + (src ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</span>';
}

function wireMockLogos(root) {
  if (!root) return;
  Array.prototype.forEach.call(root.querySelectorAll('.ms-co-logo img'), (img) => {
    const wrap = img.parentNode;
    const show = () => { img.classList.add('ok'); if (wrap) wrap.classList.add('ok'); };
    const fail = () => {
      const fb = img.getAttribute('data-fb');
      if (fb && img.src !== fb) { img.setAttribute('data-fb', ''); img.src = fb; return; }
      img.remove();
      if (wrap) wrap.classList.remove('has-img', 'ok');
    };
    if (img.complete) {
      if (img.naturalWidth) show(); else fail();
      return;
    }
    img.addEventListener('load', show);
    img.addEventListener('error', fail);
  });
}

export function isMockDetailOpen() { return ms.detailOpen; }
export function getMockHistoryItems() { return Array.isArray(ms.history) ? ms.history : []; }

function resetLegacyMockRunner() {
  state.runCtx.mock = null;
  const runner = $('#mockRunner');
  if (runner) { runner.hidden = true; runner.innerHTML = ''; }
  const setup = $('#mockSetup');
  if (setup) setup.hidden = false;
  const box = $('#mockBox');
  if (box) box.hidden = false;
}

function syncMockDetailClass() {
  resetLegacyMockRunner();
  const v = $('#v-mock');
  if (v) v.classList.toggle('is-detail', ms.detailOpen);
}

const pickModal = {
  open: false,
  loadingCos: false,
  loadingJobs: false,
  query: '',
  jobQuery: '',
  company: '',
  companyLimit: 80,
  jobs: [],
  selectedJob: null,
};

function renderMockPickModal() {
  const body = $('#mockPickBody');
  const okBtn = $('#mockPickConfirm');
  const sumEl = $('#mockPickSummary');
  if (!body) return;
  const allCos = Array.isArray(ms.companies) ? ms.companies : [];
  const q = pickModal.query.trim().toLowerCase();
  const filteredCos = allCos.filter((c) => !q || String(c).toLowerCase().includes(q));
  const coCountTxt = q
    ? t('mock.pick.coCountFiltered', { shown: fmtNum(filteredCos.length), total: fmtNum(allCos.length) })
    : t('mock.pick.coCount', { total: fmtNum(allCos.length) });

  const visibleCos = filteredCos.slice(0, pickModal.companyLimit);
  const restCos = filteredCos.length - visibleCos.length;
  const cosHTML = pickModal.loadingCos
    ? '<div class="mpick-empty">' + esc(t('mock.pick.loadingCos')) + '</div>'
    : !filteredCos.length
      ? '<div class="mpick-empty">' + esc(t('mock.pick.emptyCos')) + '</div>'
      : visibleCos.map((c) => {
        const on = c === pickModal.company;
        return '<button type="button" class="mpick-co-row' + (on ? ' on' : '') + '"'
          + ' data-mpick-co="' + esc(c) + '" aria-selected="' + (on ? 'true' : 'false') + '">'
          + companyAvatarHTML(c, 'mpick-co-av')
          + '<span class="mpick-co-nm" title="' + esc(c) + '">' + esc(c) + '</span>'
          + '<svg class="mpick-co-arr" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>'
          + '</button>';
      }).join('')
      + (restCos > 0
        ? '<button type="button" class="mpick-more" data-mpick-more>' + esc(t('mock.pick.showMoreCos', { n: fmtNum(restCos) })) + '</button>'
        : '');

  const jq = pickModal.jobQuery.trim().toLowerCase();
  const visibleJobs = pickModal.jobs.filter((j) => {
    if (!jq) return true;
    const hay = [j.title, j.city, j.region, j.level].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(jq);
  });

  let jobsHTML = '';
  if (!pickModal.company) {
    jobsHTML = '<div class="mpick-empty">' + esc(t('mock.pick.selectCoPrompt')) + '</div>';
  } else if (pickModal.loadingJobs) {
    jobsHTML = '<div class="mpick-empty">' + esc(t('mock.pick.loadingJobs', { company: pickModal.company })) + '</div>';
  } else if (!pickModal.jobs.length) {
    jobsHTML = '<div class="mpick-empty">' + esc(t('mock.pick.noJobs', { company: pickModal.company })) + '</div>';
  } else if (!visibleJobs.length) {
    jobsHTML = '<div class="mpick-empty">' + esc(t('mock.pick.emptyJobs')) + '</div>';
  } else {
    const selId = pickModal.selectedJob ? String(pickModal.selectedJob.id) : '';
    jobsHTML = visibleJobs.map((j) => {
      const id = String(j.id || '');
      const on = id && id === selId;
      const meta = [j.city || j.region || '', j.level || ''].filter(Boolean).join(' · ');
      return '<button type="button" class="mpick-job' + (on ? ' on' : '') + '" data-mpick-job="' + esc(id) + '">'
        + '<div class="mpick-job-txt"><b>' + esc(j.title || t('mock.targetJobFallback')) + '</b>'
        + (meta ? '<span>' + esc(meta) + '</span>' : '') + '</div>'
        + '<i>' + esc(on ? t('mock.pick.selected') : t('mock.pick.select')) + '</i></button>';
    }).join('');
  }

  const showJobSearch = pickModal.jobs.length > 5 || Boolean(pickModal.jobQuery);
  const rightMeta = !pickModal.company ? t('mock.pick.noCoSelected')
    : pickModal.loadingJobs ? t('mock.pick.loading')
      : t('mock.pick.jobCount', { n: fmtNum(pickModal.jobs.length) });

  const active = document.activeElement;
  const preserveInput = active && (active.id === 'mpickCoSearch' || active.id === 'mpickJobSearch');
  if (!preserveInput || !body.querySelector('.mpick-split')) {
    body.innerHTML = '<div class="mpick-split">'
      + '<div class="mpick-left">'
      + '<div class="mpick-pane-top">'
      + '<div class="mpick-sbox">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
      + '<input id="mpickCoSearch" type="search" value="' + esc(pickModal.query) + '" placeholder="' + esc(t('mock.pick.searchCoPlaceholder')) + '" autocomplete="off" aria-label="' + esc(t('mock.pick.searchCoAria')) + '" />'
      + '</div>'
      + '<div class="mpick-pane-meta"><span id="mpickCoCount">' + esc(coCountTxt) + '</span></div>'
      + '</div>'
      + '<div class="mpick-co-list" id="mpickCosWrap" role="listbox" aria-label="' + esc(t('mock.pick.coListAria')) + '">' + cosHTML + '</div>'
      + '</div>'
      + '<div class="mpick-right">'
      + '<div class="mpick-pane-top mpick-right-top">'
      + '<div class="mpick-rhead"><div class="mpick-rhead-co" id="mpickRightCoWrap">'
      + (pickModal.company ? companyAvatarHTML(pickModal.company, 'mpick-rhead-av', pickModal.jobs[0]) : '')
      + '<b id="mpickRightCo">' + esc(pickModal.company || t('mock.pick.selectRoleHeading')) + '</b></div>'
      + '<span id="mpickRightMeta">' + esc(rightMeta) + '</span></div>'
      + '<div class="mpick-sbox sm" id="mpickJobSearchWrap"' + (showJobSearch ? '' : ' hidden') + '>'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
      + '<input id="mpickJobSearch" type="search" value="' + esc(pickModal.jobQuery) + '" placeholder="' + esc(t('mock.pick.filterJobsPlaceholder')) + '" autocomplete="off" aria-label="' + esc(t('mock.pick.filterJobsAria')) + '" />'
      + '</div>'
      + '</div>'
      + '<div class="mpick-jobs" id="mpickJobsWrap">' + jobsHTML + '</div>'
      + '</div>'
      + '</div>';
  } else {
    const cw = $('#mpickCosWrap'); if (cw) cw.innerHTML = cosHTML;
    const cc = $('#mpickCoCount'); if (cc) cc.textContent = coCountTxt;
    const jw = $('#mpickJobsWrap'); if (jw) jw.innerHTML = jobsHTML;
    const rcw = $('#mpickRightCoWrap');
    if (rcw) {
      rcw.innerHTML = (pickModal.company ? companyAvatarHTML(pickModal.company, 'mpick-rhead-av', pickModal.jobs[0]) : '')
        + '<b id="mpickRightCo">' + esc(pickModal.company || t('mock.pick.selectRoleHeading')) + '</b>';
    }
    const rm = $('#mpickRightMeta'); if (rm) rm.textContent = rightMeta;
    const jsw = $('#mpickJobSearchWrap'); if (jsw) jsw.hidden = !showJobSearch;
  }
  wireMockLogos(body);

  if (okBtn) okBtn.disabled = !pickModal.selectedJob;
  const infoBtn = $('#mockPickJobInfo');
  if (infoBtn) {
    const selJobId = Number(pickModal.selectedJob && pickModal.selectedJob.id);
    if (Number.isFinite(selJobId) && selJobId > 0) {
      infoBtn.hidden = false;
      infoBtn.setAttribute('data-job-info', String(selJobId));
    } else {
      infoBtn.hidden = true;
      infoBtn.removeAttribute('data-job-info');
    }
  }
  if (sumEl) {
    if (pickModal.selectedJob) {
      const co = pickModal.company || pickModal.selectedJob.company || '';
      sumEl.innerHTML = esc(t('mock.pick.summarySelectedPrefix')) + '<b>' + esc([co, pickModal.selectedJob.title].filter(Boolean).join(' · ')) + '</b>';
    } else {
      sumEl.textContent = t('mock.pick.summaryEmpty');
    }
  }
}

function loadPickCompanyJobs(company) {
  const name = String(company || '').trim();
  pickModal.company = name;
  pickModal.jobQuery = '';
  pickModal.selectedJob = null;
  pickModal.jobs = [];
  if (!name || !window.LXR || typeof window.LXR.interviewJobs !== 'function') {
    renderMockPickModal();
    return;
  }
  pickModal.loadingJobs = true;
  renderMockPickModal();
  window.LXR.interviewJobs(name).then((data) => {
    if (pickModal.company !== name) return;
    pickModal.loadingJobs = false;
    pickModal.jobs = (data && Array.isArray(data.jobs)) ? data.jobs : [];
    if (pickModal.jobs[0] && (pickModal.jobs[0].logo_url || pickModal.jobs[0].logo_fallback_url)) {
      mergeCompanyLogos({ [name]: { logo_url: pickModal.jobs[0].logo_url, logo_fallback_url: pickModal.jobs[0].logo_fallback_url } });
    }
    pickModal.selectedJob = pickModal.jobs[0] || null;
    renderMockPickModal();
  }).catch(() => {
    if (pickModal.company !== name) return;
    pickModal.loadingJobs = false;
    pickModal.jobs = [];
    renderMockPickModal();
  });
}

export function closeMockPickModal() {
  pickModal.open = false;
  const m = $('#mockPickMask');
  if (!m) return;
  m.classList.remove('on');
  m.setAttribute('aria-hidden', 'true');
}

export function openMockPickModal() {
  const m = $('#mockPickMask');
  if (!m) { openMockDetail(); return; }
  pickModal.open = true;
  pickModal.query = '';
  pickModal.companyLimit = 80;
  m.classList.add('on');
  m.setAttribute('aria-hidden', 'false');
  syncMockSetupState();
  if (ms.companies.length) {
    renderMockPickModal();
    const firstCo = pickModal.company && ms.companies.includes(pickModal.company) ? pickModal.company : ms.companies[0];
    loadPickCompanyJobs(firstCo);
    return;
  }
  if (window.LXR && typeof window.LXR.interviewJobs === 'function') {
    pickModal.loadingCos = true;
    renderMockPickModal();
    window.LXR.interviewJobs().then((data) => {
      pickModal.loadingCos = false;
      ms.companies = (data && Array.isArray(data.companies)) ? data.companies : [];
      if (data && data.companyLogos) mergeCompanyLogos(data.companyLogos);
      renderMockPickModal();
      if (ms.companies.length) loadPickCompanyJobs(ms.companies[0]);
    }).catch(() => {
      pickModal.loadingCos = false;
      renderMockPickModal();
    });
  } else {
    renderMockPickModal();
  }
}

export function openMockDetail() {
  ms.detailOpen = true;
  syncMockDetailClass();
  ensureMockSetupLoaded();
  renderMockSetup();
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
}

export function closeMockDetail() {
  ms.detailOpen = false;
  stopPreflightMedia();
  syncMockDetailClass();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
}

let testMicStream = null, testAudioCtx = null, testRaf = 0, testCamStream = null;

export function stopPreflightMedia() {
  if (testRaf) { cancelAnimationFrame(testRaf); testRaf = 0; }
  if (testMicStream) { testMicStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testMicStream = null; }
  if (testAudioCtx) { try { testAudioCtx.close(); } catch (e) {} testAudioCtx = null; }
  if (testCamStream) { testCamStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testCamStream = null; }
  ms.micLevel = 0; ms.camOn = false; ms.camLabel = '';
}

const resumeNumericId = (r) => (r ? String(r.realId || r.id || '') : '');
const isResumeConfirmed = (r) => Boolean(r && (r.confirmed || r.segmentationConfirmed || r.segmentation_confirmed));

export function getConfirmedResumes() {
  const items = (window.LXR && Array.isArray(window.LXR.resumeItems)) ? window.LXR.resumeItems : [];
  return items.filter(isResumeConfirmed);
}

function selectDefaultJobIfEmpty() {
  if (ms.selectedJob) return;
  if (ms.favorites.length > 0) { ms.selectedJob = ms.favorites[0]; loadDnaPreview(ms.selectedJob.company); }
  else if (ms.companyJobs.length > 0) { ms.selectedJob = ms.companyJobs[0]; loadDnaPreview(ms.selectedJob.company); }
}

function normText(v) {
  return String(v || '').trim().toLowerCase();
}

function selectedJobIdentityKey(job) {
  if (!job) return '';
  const id = Number(job.id) || 0;
  if (id > 0) return 'id:' + id;
  const co = normText(job.company || job.c || ms.selectedCompany);
  const title = normText(job.title);
  return (co || title) ? ('txt:' + co + '|' + title) : '';
}

function isOptMatchingJob(rec, job) {
  if (!rec || !job) return false;
  const jId = Number(job.id) || 0;
  const rId = Number(rec.job_id) || 0;
  if (jId > 0 && rId > 0) return jId === rId;
  const jTitle = normText(job.title);
  const rTitle = normText(rec.target_position);
  if (!jTitle || !rTitle || jTitle !== rTitle) return false;
  const jCo = normText(job.company || job.c || ms.selectedCompany);
  const rCo = normText(rec.target_company);
  return !jCo || !rCo || jCo === rCo;
}

function optScoreInfo(rec) {
  if (!rec) return { before: null, after: null, label: '' };
  const cmp = rec.score_comparison || rec.comparison || null;
  const bCmp = cmp && cmp.original && Number(cmp.original.match_score);
  const aCmp = cmp && cmp.optimized && Number(cmp.optimized.match_score);
  let before = Number.isFinite(bCmp) ? bCmp : Number(rec.original_score ?? rec.originalScore ?? rec.diagnosis?.before?.score?.overall);
  let after = Number.isFinite(aCmp) ? aCmp : Number(rec.optimized_score ?? rec.optimizedScore ?? rec.diagnosis?.after?.score?.overall);
  before = Number.isFinite(before) ? Math.round(before) : null;
  after = Number.isFinite(after) ? Math.round(after) : null;
  if (before != null && after != null) {
    const diff = after - before;
    const dTxt = diff > 0 ? ' (+' + diff + ')' : diff < 0 ? ' (' + diff + ')' : '';
    return { before, after, label: t('mock.setup.atsScoreDiff', { before, after, diff: dTxt }) };
  }
  if (after != null) return { before: null, after, label: t('mock.setup.atsScoreSingle', { after }) };
  return { before: null, after: null, label: '' };
}

function availableAtsOptimizations() {
  const confirmed = getConfirmedResumes();
  const confirmedById = new Map();
  confirmed.forEach((r) => {
    const id = resumeNumericId(r);
    if (id) confirmedById.set(id, r);
  });
  if (!confirmedById.size) return [];

  const rawItems = typeof hooks.atsHistoryItems === 'function' ? hooks.atsHistoryItems() : [];
  const list = Array.isArray(rawItems) ? rawItems.slice() : [];

  // 若用户刚在 ATS 页保存完优化但历史刷新仍在途中，把内存里的最新优化版本也纳入候选。
  const memOpt = typeof hooks.getCurrentAtsVersion === 'function' ? hooks.getCurrentAtsVersion() : null;
  if (memOpt && memOpt.optimizationId && memOpt.resumeId && !list.some((x) => x && String(x.id) === String(memOpt.optimizationId))) {
    const j = memOpt.j || {};
    list.unshift({
      id: memOpt.optimizationId,
      resume_id: Number(memOpt.resumeId),
      job_id: Number(j.id) || null,
      target_company: j.c || j.company || '',
      target_position: j.title || '',
      target_region: j.city || '',
      original_score: memOpt.originalScore ?? null,
      optimized_score: memOpt.optimizedScore ?? null,
      score_comparison: memOpt.comparison || null,
      diagnosis: memOpt.diagnosis || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      _mem: true,
    });
  }

  const mapped = [];
  const seenIds = new Set();
  list.forEach((rec) => {
    if (!rec || !rec.id) return;
    const optId = String(rec.id);
    if (seenIds.has(optId)) return;
    const rId = rec.resume_id != null ? String(rec.resume_id) : '';
    if (!rId || !confirmedById.has(rId)) return;
    seenIds.add(optId);
    const baseResume = confirmedById.get(rId);
    const baseName = baseResume.name || baseResume.file_name || t('mock.resumeFallback', { id: rId });
    const ts = Date.parse(rec.updated_at || rec.created_at || '') || 0;
    const dateStr = String(rec.updated_at || rec.created_at || '').slice(0, 10);
    const score = optScoreInfo(rec);
    const targetLabel = [String(rec.target_company || '').trim(), String(rec.target_position || '').trim()].filter(Boolean).join(' · ');
    mapped.push({
      optId,
      resumeId: rId,
      baseName,
      jobId: Number(rec.job_id) || 0,
      targetCompany: String(rec.target_company || '').trim(),
      targetPosition: String(rec.target_position || '').trim(),
      targetLabel,
      scoreLabel: score.label,
      beforeScore: score.before,
      afterScore: score.after,
      dateStr,
      ts,
      matchesJob: isOptMatchingJob(rec, ms.selectedJob),
      record: rec,
    });
  });

  mapped.sort((a, b) => (b.ts - a.ts) || (Number(b.optId) - Number(a.optId)));
  return mapped;
}

export function syncMockSetupState() {
  if (!ms.languageTouched) ms.language = isEn() ? 'en' : 'zh';
  const confirmed = getConfirmedResumes();
  const activeId = confirmedResumeId();
  const jobKeyNow = selectedJobIdentityKey(ms.selectedJob);
  const allOpts = availableAtsOptimizations();
  const jobOpts = allOpts.filter((o) => o.matchesJob);

  // 如果用户切到了新的目标岗位，清除手动锁定，重新按新岗位自动匹配 ATS 优化版
  if (ms.manualResumePickJobKey && ms.manualResumePickJobKey !== jobKeyNow) {
    ms.manualResumePickJobKey = '';
  }

  // 校验当前选中的 optimizationId 是否仍有效
  if (ms.optimizationId && !allOpts.some((o) => o.optId === String(ms.optimizationId))) {
    ms.optimizationId = '';
  }
  if (!ms.resumeId || !confirmed.some((r) => resumeNumericId(r) === String(ms.resumeId))) {
    ms.resumeId = activeId ? String(activeId) : (confirmed[0] ? resumeNumericId(confirmed[0]) : '');
  }

  // 未手动干预本岗位选择时：有本岗位 ATS 优化版则默认使用最新一份；否则回退原始简历
  if (!ms.manualResumePickJobKey) {
    if (jobOpts.length > 0) {
      ms.optimizationId = jobOpts[0].optId;
      ms.resumeId = jobOpts[0].resumeId;
    } else {
      ms.optimizationId = '';
      if (!ms.resumeId || !confirmed.some((r) => resumeNumericId(r) === String(ms.resumeId))) {
        ms.resumeId = activeId ? String(activeId) : (confirmed[0] ? resumeNumericId(confirmed[0]) : '');
      }
    }
  }
}

export function onAtsHistoryUpdatedForMock() {
  if (!ms.detailOpen) return;
  syncMockSetupState();
  renderMockSetup();
}

export function refreshMockHistory() {
  if (isGuestSession() || !window.LXR || typeof window.LXR.dashboardInterviews !== 'function') return Promise.resolve([]);
  return window.LXR.dashboardInterviews().then((data) => {
    ms.history = (data && Array.isArray(data.interviews)) ? data.interviews : [];
    ms.historyLoaded = true;
    renderMockSetup();
    if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
    if (typeof hooks.paintMe === 'function') hooks.paintMe();
    return ms.history;
  }).catch(() => { ms.historyLoaded = true; return []; });
}

const dnaCache = new Map();

function loadDnaPreview(company) {
  const name = String(company || '').trim();
  if (!name || !window.LXR || typeof window.LXR.companyDna !== 'function') return;
  if (dnaCache.has(name)) {
    ms.dnaCompany = name;
    ms.dnaLoading = false;
    ms.dna = dnaCache.get(name);
    renderMockSetup();
    return;
  }
  if (name === ms.dnaCompany && ms.dnaLoading) return;
  ms.dnaCompany = name; ms.dnaLoading = true; ms.dna = null;
  renderMockSetup();
  window.LXR.companyDna(name).then((data) => {
    dnaCache.set(name, data || null);
    if (ms.dnaCompany !== name) return;
    ms.dnaLoading = false; ms.dna = data || null; renderMockSetup();
  }).catch(() => {
    if (ms.dnaCompany !== name) return;
    ms.dnaLoading = false; ms.dna = null; renderMockSetup();
  });
}

function loadCompanyJobs(company) {
  const name = String(company || '').trim();
  if (!name || !window.LXR || typeof window.LXR.interviewJobs !== 'function') return;
  ms.selectedCompany = name; ms.loadingCompanyJobs = true;
  renderMockSetup();
  window.LXR.interviewJobs(name).then((data) => {
    ms.loadingCompanyJobs = false;
    ms.companyJobs = (data && Array.isArray(data.jobs)) ? data.jobs : [];
    if (ms.tab === 'company' && ms.companyJobs.length > 0) {
      ms.selectedJob = ms.companyJobs[0];
      loadDnaPreview(ms.selectedJob.company || name);
    }
    renderMockSetup();
  }).catch(() => { ms.loadingCompanyJobs = false; ms.companyJobs = []; renderMockSetup(); });
}

export function ensureMockSetupLoaded() {
  if (!isGuestSession() && typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
  syncMockSetupState();
  if (ms.loading || !window.LXR) return;
  if (ms.loaded) { if (!ms.historyLoaded && !isGuestSession()) refreshMockHistory(); renderMockSetup(); return; }
  ms.loading = true;
  const favP = (!isGuestSession() && typeof window.LXR.interviewFavorites === 'function')
    ? window.LXR.interviewFavorites().catch(() => ({ favorites: [] })) : Promise.resolve({ favorites: [] });
  const compP = typeof window.LXR.interviewJobs === 'function'
    ? window.LXR.interviewJobs().catch(() => ({ companies: [] })) : Promise.resolve({ companies: [] });
  Promise.all([favP, compP, refreshMockHistory()]).then(([favRes, compRes]) => {
    ms.loading = false; ms.loaded = true;
    ms.favorites = (favRes && Array.isArray(favRes.favorites)) ? favRes.favorites : [];
    ms.companies = (compRes && Array.isArray(compRes.companies)) ? compRes.companies : [];
    if (compRes && compRes.companyLogos) mergeCompanyLogos(compRes.companyLogos);
    if (!ms.favorites.length && ms.companies.length) ms.tab = 'company';
    if (ms.companies.length && !ms.selectedCompany) {
      ms.selectedCompany = ms.companies[0];
      if (!ms.favorites.length) loadCompanyJobs(ms.selectedCompany);
    }
    selectDefaultJobIfEmpty();
    renderMockSetup();
  }).catch(() => { ms.loading = false; ms.loaded = true; renderMockSetup(); });
}

/**
 * 从岗位卡/队列点「立即开始」时，把该岗位预选到 L2 面试准备台（绝不退回老的 #mockRunner 卡片）。
 * 即使队列里是未加载到首页的跨页岗位或遗留纯数字 ID，也会自动补全真实 jobId 与岗位详情。
 */
export function selectMockJob(k) {
  resetLegacyMockRunner();
  const key = String(k == null ? '' : k).trim();
  if (!key) return false;
  const qIt = qItemOf('mock', key) || qItemOf('ats', key);
  const j = findJob(key);
  const numericKey = /^\d+$/.test(key) ? key : '';
  let id = String(
    resolveJobId(key, j, qIt)
    || (j && j.id)
    || numericKey
    || '',
  ).trim();
  if (!id && j && j.title) {
    const targetTitle = String(j.title).trim().toLowerCase();
    const targetCo = String(j.c || j.company || '').trim().toLowerCase();
    const hitFav = (ms.favorites || []).find((f) => f
      && String(f.title || '').trim().toLowerCase() === targetTitle
      && (!targetCo || !f.company || String(f.company).trim().toLowerCase() === targetCo));
    if (hitFav && hitFav.id) id = String(hitFav.id);
  }
  if (!id) {
    const co = String((j && (j.c || j.company)) || '').trim();
    const title = String((j && j.title) || '').trim();
    if (co && co !== UNKNOWN_CO_ZH && co.toLowerCase() !== 'unknown company' && window.LXR && typeof window.LXR.interviewJobs === 'function') {
      window.LXR.interviewJobs(co).then((data) => {
        const jobs = (data && Array.isArray(data.jobs)) ? data.jobs : [];
        const exact = jobs.find((r) => r && String(r.title || '').trim().toLowerCase() === title.toLowerCase());
        if (exact && exact.id) {
          const realId = String(exact.id);
          const nextMeta = Object.assign({}, j || {}, {
            id: realId,
            c: co,
            title: exact.title || title,
            city: exact.region || (j && j.city) || '',
            logo: exact.logo_url || (j && j.logo) || '',
            logoFallback: exact.logo_fallback_url || (j && j.logoFallback) || '',
          });
          state.matchCards[key] = nextMeta;
          if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(key, realId);
          if (qIt) {
            qIt.jobId = realId;
            qIt.meta = Object.assign({}, nextMeta, qIt.meta || {}, { id: realId });
          }
          selectMockJob(key);
          return;
        }
        toast(t('mock.toast.jobNotFound'));
      }).catch(() => {
        toast(t('mock.toast.jobFetchFail'));
      });
      return true;
    }
    return false;
  }

  const company = (j && !j.pendingHydrate && j.c !== id) ? String(j.c || j.company || '').trim() : '';
  const title = (j && !j.pendingHydrate && j.title && j.title !== id) ? String(j.title).trim() : '';
  const city = (j && j.city && j.city !== '—') ? String(j.city).trim() : '';
  const needsHydrate = Boolean((!title || !company) && window.LXR && typeof window.LXR.jobDetail === 'function');
  ms.entrySource = 'queue';
  ms.manualResumePickJobKey = '';
  ms.selectedJob = {
    id,
    title: title || t('mock.setup.loadingJobNum', { id }),
    company: company || (title ? '' : t('mock.setup.syncingJob')),
    c: company || '',
    city,
    logo: (j && j.logo) || '',
    logoFallback: (j && j.logoFallback) || '',
    hydrating: needsHydrate,
  };
  ensureMockSetupLoaded();
  ms.detailOpen = true;
  syncMockDetailClass();
  renderMockSetup();
  if (company) loadDnaPreview(company);

  if ((!title || !company) && window.LXR && typeof window.LXR.jobDetail === 'function') {
    window.LXR.jobDetail(id).then((detail) => {
      if (!detail) return;
      const realCo = String(detail.company || '').trim();
      const realTitle = String(detail.title || '').trim();
      const realCity = String(detail.region || '').trim();
      const realLogo = String(detail.logo_url || '').trim();
      const realFb = String(detail.logo_fallback_url || '').trim();
      if (realCo && realTitle) {
        const realKey = realCo + '|' + realTitle;
        state.matchCards[realKey] = {
          id: String(detail.id || id),
          c: realCo,
          i: realCo.charAt(0).toUpperCase(),
          title: realTitle,
          city: realCity,
          level: '',
          ind: '',
          payText: String(detail.salary_range || '').trim(),
          logo: realLogo,
          logoFallback: realFb,
        };
        if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(realKey, String(detail.id || id));
      }
      if (ms.selectedJob && String(ms.selectedJob.id) === String(id)) {
        ms.selectedJob = {
          id: String(detail.id || id),
          title: realTitle || t('mock.targetJobFallback'),
          company: realCo,
          c: realCo,
          city: realCity,
          logo: realLogo,
          logoFallback: realFb,
          hydrating: false,
        };
        renderMockSetup();
        if (realCo) loadDnaPreview(realCo);
      }
    }).catch((err) => {
      if (err && (err.status === 404 || err.status === 410)) {
        markJobOffline(key, Number(id));
        if (ms.selectedJob && String(ms.selectedJob.id) === String(id)) {
          closeMockDetail();
          toast(t('mock.toast.jobOffline'));
        }
        return;
      }
      if (ms.selectedJob && String(ms.selectedJob.id) === String(id) && ms.selectedJob.hydrating) {
        ms.selectedJob.hydrating = false;
        renderMockSetup();
      }
    });
  }

  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
  return true;
}

async function runMicPreflight(preferredId) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ms.micState = 'blocked'; ms.micErrorKey = 'mock.mic.errUnsupported'; ms.micError = t(ms.micErrorKey);
    renderMockSetup(); return;
  }
  const wantId = String(preferredId != null ? preferredId : (ms.micDeviceId || getPreferredMicDeviceId() || '')).trim();
  ms.micState = 'checking'; ms.micErrorKey = ''; ms.micError = ''; ms.micHeardSpeech = false; ms.micLevel = 0;
  renderMockSetup();
  try {
    if (testRaf) { cancelAnimationFrame(testRaf); testRaf = 0; }
    if (testMicStream) { testMicStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testMicStream = null; }
    testMicStream = await openMicStream(wantId);
    const track = typeof testMicStream.getAudioTracks === 'function' ? testMicStream.getAudioTracks()[0] : null;
    const settings = track && typeof track.getSettings === 'function' ? track.getSettings() : null;
    const actualId = String((settings && settings.deviceId) || wantId || '');
    const actualLabel = String((track && track.label) || '').trim();
    if (actualId) {
      ms.micDeviceId = actualId;
      setPreferredMicDeviceId(actualId);
    }
    ms.micDeviceLabel = actualLabel;
    const devices = await listAudioInputDevices();
    if (devices.length) {
      ms.micDevices = devices;
      if (!ms.micDeviceId || !devices.some((d) => d.deviceId === ms.micDeviceId)) {
        ms.micDeviceId = devices[0].deviceId;
        setPreferredMicDeviceId(ms.micDeviceId);
      }
      const matched = devices.find((d) => d.deviceId === ms.micDeviceId);
      if (matched && matched.label) ms.micDeviceLabel = matched.label;
    }

    if (testAudioCtx) { try { await testAudioCtx.close(); } catch (e) {} testAudioCtx = null; }
    testAudioCtx = createMediaStreamAudioContext(testMicStream);
    if (testAudioCtx) {
      if (testAudioCtx.state === 'suspended') await testAudioCtx.resume().catch(() => {});
      const src = testAudioCtx.createMediaStreamSource(testMicStream);
      const analyser = testAudioCtx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const floatBuf = typeof analyser.getFloatTimeDomainData === 'function' ? new Float32Array(analyser.fftSize) : null;
      const byteBuf = floatBuf ? null : new Uint8Array(analyser.fftSize);
      const agcState = { gain: 1 };
      const sampleLoop = () => {
        if (!testMicStream || ms.micState !== 'ready') return;
        let peak = 0;
        let samples = floatBuf;
        if (floatBuf) {
          analyser.getFloatTimeDomainData(floatBuf);
          for (let i = 0; i < floatBuf.length; i++) { const d = Math.abs(floatBuf[i]); if (d > peak) peak = d; }
        } else if (byteBuf) {
          analyser.getByteTimeDomainData(byteBuf);
          samples = new Float32Array(byteBuf.length);
          for (let i = 0; i < byteBuf.length; i++) {
            const v = (byteBuf[i] - 128) / 128;
            samples[i] = v;
            const d = Math.abs(v);
            if (d > peak) peak = d;
          }
        }
        const { meterLevel } = applyAdaptiveMicGain(samples, peak, agcState);
        ms.micLevel = meterLevel;
        const fill = $('#mockMicMeterFill');
        if (fill) fill.style.width = Math.max(6, ms.micLevel) + '%';
        if (!ms.micHeardSpeech && peak >= 0.002) {
          ms.micHeardSpeech = true;
          const ttl = $('#mockMicTitle');
          if (ttl) ttl.textContent = t('mock.mic.heardTitle');
          const sub = $('#mockMicSub');
          if (sub) sub.textContent = ms.micDeviceLabel ? t('mock.mic.heardSubDevice', { label: ms.micDeviceLabel }) : t('mock.mic.heardSub');
        }
        testRaf = requestAnimationFrame(sampleLoop);
      };
      try { ms.vadReady = (await fetch('/vad/silero_vad_v5.onnx', { method: 'HEAD' })).ok; } catch { ms.vadReady = false; }
      ms.micState = 'ready'; renderMockSetup(); testRaf = requestAnimationFrame(sampleLoop); return;
    }
    ms.micState = 'ready'; renderMockSetup();
  } catch (err) {
    ms.micState = 'blocked';
    const name = err && err.name;
    ms.micErrorKey = (name === 'NotAllowedError' || name === 'PermissionDeniedError')
      ? 'mock.mic.errDenied'
      : 'mock.mic.errNotFound';
    ms.micError = t(ms.micErrorKey);
    renderMockSetup();
  }
}

async function toggleCamPreflight() {
  if (ms.camOn) {
    if (testCamStream) { testCamStream.getTracks().forEach((tr) => { try { tr.stop(); } catch (e) {} }); testCamStream = null; }
    ms.camOn = false; ms.camErrorKey = ''; ms.camError = ''; ms.camLabel = ''; renderMockSetup(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ms.camErrorKey = 'mock.cam.errUnsupported'; ms.camError = t(ms.camErrorKey); renderMockSetup(); return;
  }
  try {
    testCamStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' } });
    ms.camOn = true; ms.camErrorKey = ''; ms.camError = '';
    const track = testCamStream.getVideoTracks()[0];
    ms.camLabel = (track && track.label ? String(track.label) : '').slice(0, 40);
    renderMockSetup();
    const video = $('#mockSetupCam');
    if (video) { video.srcObject = testCamStream; video.play().catch(() => {}); }
  } catch {
    ms.camOn = false; ms.camErrorKey = 'mock.cam.errDenied'; ms.camError = t(ms.camErrorKey); renderMockSetup();
  }
}

/* ---------------------------------------------------------------- Renderers */

function resumeOptions() {
  return getConfirmedResumes().map((r) => {
    const id = resumeNumericId(r);
    const name = r.name || r.file_name || t('mock.resumeFallback', { id });
    const size = r.fileSize || r.file_size;
    const meta = size ? t('mock.setup.resumeMetaSize', { mb: (Number(size) / (1024 * 1024)).toFixed(2) }) : t('mock.setup.resumeMetaConfirmed');
    return { id, name, meta };
  });
}

function activeResumeSelection() {
  const originals = resumeOptions();
  const allOpts = availableAtsOptimizations();
  const jobOpts = allOpts.filter((o) => o.matchesJob);
  const otherOpts = allOpts.filter((o) => !o.matchesJob).slice(0, 5);
  const selectedOpt = ms.optimizationId ? allOpts.find((o) => o.optId === String(ms.optimizationId)) : null;
  if (selectedOpt) {
    return {
      kind: selectedOpt.matchesJob ? 'ats_job' : 'ats_other',
      resumeId: selectedOpt.resumeId,
      optimizationId: selectedOpt.optId,
      name: selectedOpt.baseName,
      opt: selectedOpt,
      originals,
      jobOpts,
      otherOpts,
    };
  }
  const orig = originals.find((o) => o.id === String(ms.resumeId)) || originals[0] || null;
  return {
    kind: 'original',
    resumeId: orig ? orig.id : '',
    optimizationId: '',
    name: orig ? orig.name : '',
    orig,
    opt: null,
    originals,
    jobOpts,
    otherOpts,
  };
}

function resumeFieldHTML() {
  const sel = activeResumeSelection();
  if (!sel.originals.length) {
    return '<div class="ms-warn"><span>' + esc(t('mock.setup.noConfirmedResume')) + '</span>'
      + '<button type="button" class="ms-warn-btn" data-go="resume">' + esc(t('mock.setup.confirmResumeBtn')) + '</button></div>';
  }
  const open = ms.menu === 'resume';
  const isAtsJob = sel.kind === 'ats_job';
  const isAtsOther = sel.kind === 'ats_other';
  const isAts = isAtsJob || isAtsOther;
  const bestJobOpt = sel.jobOpts[0] || null;
  const jobTitle = String((ms.selectedJob && ms.selectedJob.title) || t('mock.setup.currentRole')).trim();

  const btnCls = isAtsJob ? 'is-ats' : isAtsOther ? 'is-ats-other' : 'is-orig';
  const badgeIcon = isAts ? ICON.spark : ICON.file;
  const versionPill = isAtsJob
    ? '<span class="ms-ver-tag is-ats">' + esc(t('mock.setup.pillAtsJob')) + '</span>'
    : isAtsOther
      ? '<span class="ms-ver-tag is-ats-other">' + esc(t('mock.setup.pillAtsOther')) + '</span>'
      : '<span class="ms-ver-tag is-orig">' + esc(t('mock.resumeTag.original')) + '</span>';

  let subMeta = '';
  if (isAtsJob && sel.opt) {
    subMeta = [
      t('mock.setup.subAtsJob'),
      sel.opt.scoreLabel,
      sel.opt.dateStr ? t('mock.setup.updatedAt', { date: sel.opt.dateStr }) : '',
    ].filter(Boolean).join(' · ');
  } else if (isAtsOther && sel.opt) {
    subMeta = [
      sel.opt.targetLabel ? t('mock.setup.subAtsOtherFor', { target: sel.opt.targetLabel }) : t('mock.setup.subAtsOther'),
      sel.opt.scoreLabel,
      sel.opt.dateStr,
    ].filter(Boolean).join(' · ');
  } else {
    subMeta = bestJobOpt
      ? t('mock.setup.subOrigHasAts')
      : t('mock.setup.subOrigNoAts');
  }

  let menuHTML = '';
  if (open) {
    const groups = [];
    if (sel.jobOpts.length) {
      groups.push(
        '<div class="ms-menu-grp is-ats">' + esc(t('mock.setup.menuGrpAtsJob')) + '</div>'
        + sel.jobOpts.map((o) => {
          const on = sel.optimizationId === o.optId;
          const meta = [o.scoreLabel || t('mock.setup.menuAtsRewritten'), o.dateStr ? t('mock.setup.updatedAt', { date: o.dateStr }) : ''].filter(Boolean).join(' · ');
          return '<button type="button" role="option" class="ms-menu-item is-ats' + (on ? ' on' : '') + '"'
            + ' data-ms-pick="resume-opt" data-ms-value="' + esc(o.optId) + '" data-ms-resume-id="' + esc(o.resumeId) + '"'
            + ' aria-selected="' + (on ? 'true' : 'false') + '">'
            + '<span class="ms-mi-ic is-ats">' + ICON.spark + '</span>'
            + '<span class="ms-resume-main">'
            + '<span class="ms-resume-title-row"><b>' + esc(o.baseName) + '</b><span class="ms-ver-tag is-ats">' + esc(t('mock.setup.tagAtsShort')) + '</span></span>'
            + '<small>' + esc(meta) + '</small>'
            + '</span>'
            + (on ? '<span class="ms-tag-ok">' + esc(t('mock.currentBadge')) + '</span>' : '')
            + '</button>';
        }).join(''),
      );
    }

    groups.push(
      '<div class="ms-menu-grp">' + esc(t('mock.setup.menuGrpOrig')) + '</div>'
      + sel.originals.map((o) => {
        const on = !sel.optimizationId && sel.resumeId === o.id;
        const hasJobOpt = sel.jobOpts.some((opt) => opt.resumeId === o.id);
        const meta = hasJobOpt ? t('mock.setup.menuOrigHasAts') : t('mock.setup.menuOrigMeta', { meta: o.meta });
        return '<button type="button" role="option" class="ms-menu-item is-orig' + (on ? ' on' : '') + '"'
          + ' data-ms-pick="resume-orig" data-ms-value="' + esc(o.id) + '" aria-selected="' + (on ? 'true' : 'false') + '">'
          + '<span class="ms-mi-ic is-orig">' + ICON.file + '</span>'
          + '<span class="ms-resume-main">'
          + '<span class="ms-resume-title-row"><b>' + esc(o.name) + '</b><span class="ms-ver-tag is-orig">' + esc(t('mock.resumeTag.original')) + '</span></span>'
          + '<small>' + esc(meta) + '</small>'
          + '</span>'
          + (on ? '<span class="ms-tag-ok">' + esc(t('mock.currentBadge')) + '</span>' : '')
          + '</button>';
      }).join(''),
    );

    if (sel.otherOpts.length) {
      groups.push(
        '<div class="ms-menu-grp">' + esc(t('mock.setup.menuGrpAtsOther')) + '</div>'
        + sel.otherOpts.map((o) => {
          const on = sel.optimizationId === o.optId;
          const meta = [
            o.targetLabel ? t('mock.setup.menuOtherFor', { target: o.targetLabel }) : t('mock.setup.menuOtherFallback'),
            o.scoreLabel,
            o.dateStr,
          ].filter(Boolean).join(' · ');
          return '<button type="button" role="option" class="ms-menu-item is-ats-other' + (on ? ' on' : '') + '"'
            + ' data-ms-pick="resume-opt" data-ms-value="' + esc(o.optId) + '" data-ms-resume-id="' + esc(o.resumeId) + '"'
            + ' aria-selected="' + (on ? 'true' : 'false') + '">'
            + '<span class="ms-mi-ic is-ats-other">' + ICON.spark + '</span>'
            + '<span class="ms-resume-main">'
            + '<span class="ms-resume-title-row"><b>' + esc(o.baseName) + '</b><span class="ms-ver-tag is-ats-other">' + esc(t('mock.setup.tagOtherAts')) + '</span></span>'
            + '<small>' + esc(meta) + '</small>'
            + '</span>'
            + (on ? '<span class="ms-tag-ok">' + esc(t('mock.currentBadge')) + '</span>' : '')
            + '</button>';
        }).join(''),
      );
    }

    menuHTML = '<div class="ms-menu" role="listbox" aria-label="' + esc(t('mock.setup.menuAria')) + '">' + groups.join('') + '</div>';
  }

  let bannerHTML = '';
  if (isAtsJob && sel.opt) {
    bannerHTML = '<div class="ms-ats-banner is-ats" data-mock-resume-banner="ats-job">'
      + '<div class="ms-ats-btxt"><b>' + esc(t('mock.setup.bannerAtsJobTitle')) + '</b>'
      + '<span>' + esc(t('mock.setup.bannerAtsJobDesc')) + '</span></div>'
      + '<button type="button" class="ms-ats-bact ghost" data-mock-view-ats-opt="' + esc(sel.opt.optId) + '">' + esc(t('mock.setup.bannerViewCompare')) + '</button>'
      + '</div>';
  } else if (isAtsOther) {
    bannerHTML = '<div class="ms-ats-banner is-other" data-mock-resume-banner="ats-other">'
      + '<div class="ms-ats-btxt"><b>' + esc(t('mock.setup.bannerAtsOtherTitle')) + '</b>'
      + '<span>' + esc(t('mock.setup.bannerAtsOtherDesc', { role: jobTitle })) + '</span></div>'
      + '<button type="button" class="ms-ats-bact" data-mock-go-ats>' + esc(t('mock.setup.bannerGoAtsRole')) + '</button>'
      + '</div>';
  } else if (bestJobOpt) {
    const hasAtsTitle = bestJobOpt.scoreLabel
      ? t('mock.setup.bannerHasAtsTitleScore', { score: bestJobOpt.scoreLabel })
      : t('mock.setup.bannerHasAtsTitle');
    bannerHTML = '<div class="ms-ats-banner is-switch" data-mock-resume-banner="has-job-ats">'
      + '<div class="ms-ats-btxt"><b>' + esc(hasAtsTitle) + '</b>'
      + '<span>' + esc(t('mock.setup.bannerHasAtsDesc')) + '</span></div>'
      + '<button type="button" class="ms-ats-bact primary" data-mock-use-job-ats="' + esc(bestJobOpt.optId) + '">' + esc(t('mock.setup.bannerSwitchAts')) + '</button>'
      + '</div>';
  } else {
    bannerHTML = '<div class="ms-ats-banner is-nudge" data-mock-resume-banner="suggest-ats">'
      + '<div class="ms-ats-btxt"><b>' + esc(t('mock.setup.bannerNudgeTitle')) + '</b>'
      + '<span>' + esc(t('mock.setup.bannerNudgeDesc', { role: jobTitle })) + '</span></div>'
      + '<button type="button" class="ms-ats-bact primary" data-mock-go-ats>' + esc(t('mock.setup.bannerGoAts')) + '</button>'
      + '</div>';
  }

  return '<div class="ms-resume"' + (open ? ' data-open="1"' : '') + '>'
    + '<button type="button" class="ms-resume-btn ' + btnCls + '" data-ms-menu="resume" aria-haspopup="listbox" aria-expanded="' + (open ? 'true' : 'false') + '">'
    + '<span class="ms-resume-badge-ic ' + btnCls + '">' + badgeIcon + '</span>'
    + '<span class="ms-resume-main">'
    + '<span class="ms-resume-title-row"><b>' + esc(sel.name) + '</b>' + versionPill + '</span>'
    + '<small>' + esc(subMeta) + '</small>'
    + '</span>'
    + '<span class="ms-resume-switch">' + esc(t('mock.setup.switchBtn')) + '</span>'
    + '<span class="ms-chev">' + ICON.chev + '</span>'
    + '</button>'
    + menuHTML
    + '</div>'
    + bannerHTML;
}

function segTabsHTML() {
  const tabs = [
    ['favorites', t('mock.setup.tabFavorites', { n: fmtNum(ms.favorites.length) })],
    ['company', t('mock.setup.tabCompany', { n: fmtNum(ms.companies.length) })],
  ];
  return '<div class="ms-tabs" role="tablist">' + tabs.map(([key, label]) => (
    '<button type="button" role="tab" aria-selected="' + (ms.tab === key ? 'true' : 'false') + '"'
    + ' class="ms-tab' + (ms.tab === key ? ' on' : '') + '" data-mock-tab="' + key + '">'
    + '<span class="ms-ic">' + (key === 'favorites' ? ICON.star : ICON.folder) + '</span>' + esc(label) + '</button>'
  )).join('') + '</div>';
}

function selectField({ id, icon, value, options, label }) {
  return selectHTML({ id, icon, value, options, label, placeholder: t('mock.setup.noOptions') });
}

function dnaHintHTML() {
  if (!ms.selectedJob) return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(t('mock.dna.pickPrompt')) + '</p>';
  const company = ms.selectedJob.company || ms.dnaCompany;
  if (ms.dnaLoading) return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(t('mock.dna.loading', { company })) + '</p>';
  const d = ms.dna;
  if (!d || d.available === false) {
    return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(t('mock.dna.unavailable', { company: company || t('mock.dna.targetCompanyFallback') })) + '</p>';
  }
  const lead = (d.focusAreas && d.focusAreas[0] && d.focusAreas[0].dimension) ? d.focusAreas[0].dimension : '';
  const text = [lead, d.tagline].filter(Boolean).join(' · ') || t('mock.dna.loadedDefault');
  return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(text) + '</p>';
}

function deviceHTML() {
  const ready = ms.micState === 'ready';
  const micTitle = ready
    ? (ms.micHeardSpeech ? t('mock.mic.heardTitle') : t('mock.mic.connectedTitle'))
    : ms.micState === 'blocked' ? t('mock.mic.blockedTitle') : ms.micState === 'checking' ? t('mock.mic.checkingTitle') : t('mock.mic.idleTitle');
  const micSub = ready
    ? (ms.micHeardSpeech
        ? (ms.micDeviceLabel ? t('mock.mic.heardSubDevice', { label: ms.micDeviceLabel }) : t('mock.mic.heardSub'))
        : t('mock.mic.connectedSub'))
    : t('mock.mic.idleSub');
  const micBadge = ready
    ? '<span class="ms-dev-badge is-ok">' + esc(t('mock.dev.ready')) + '</span>'
    : '<span class="ms-dev-badge is-req">' + esc(t('mock.dev.required')) + '</span>';
  const camTitle = ms.camOn
    ? (ms.camLabel ? t('mock.cam.readyNamed', { label: ms.camLabel }) : t('mock.cam.ready'))
    : ms.camError ? t('mock.cam.skipped') : t('mock.cam.off');
  const camSub = ms.camOn
    ? t('mock.cam.offHint')
    : t('mock.cam.optionalHint');
  const camBadge = ms.camOn
    ? '<span class="ms-dev-badge is-ok">' + esc(t('mock.dev.on')) + '</span>'
    : '<span class="ms-dev-badge is-opt">' + esc(t('mock.dev.optional')) + '</span>';
  const micPicker = (ready && ms.micDevices.length > 0)
    ? '<div class="ms-field-group ms-mic-pick"><label class="ms-flbl">' + esc(t('mock.mic.deviceLabel')) + '</label>'
      + selectField({
        id: 'msMicSel',
        icon: ICON.mic,
        value: ms.micDeviceId || (ms.micDevices[0] && ms.micDevices[0].deviceId) || '',
        label: t('mock.mic.deviceLabel'),
        options: ms.micDevices.map((d) => ({ value: d.deviceId, text: d.label })),
      }) + '</div>'
    : '';
  return '<button type="button" class="ms-device mic' + (ready ? ' on' : '') + '" data-mock-mic-test aria-label="' + esc(micTitle) + '">'
    + '<span class="ms-wave"><span class="ms-wave-ic">' + ICON.micWave + '</span><i class="ms-wave-bar"><i id="mockMicMeterFill" style="width:'
    + Math.max(6, ms.micLevel) + '%"></i></i></span>'
    + '<span class="ms-dev-text"><span class="ms-dev-top"><b id="mockMicTitle">' + esc(micTitle) + '</b>' + micBadge + '</span><small id="mockMicSub">' + esc(micSub) + '</small></span></button>'
    + micPicker
    + (ms.micError ? '<p class="ms-err" data-mock-mic-error>' + esc(ms.micError) + '</p>' : '')
    + '<button type="button" class="ms-device camera' + (ms.camOn ? ' on' : '') + '" data-mock-cam-toggle aria-label="' + esc(camTitle) + '">'
    + '<span class="ms-preview"><video id="mockSetupCam" autoplay muted playsinline' + (ms.camOn ? '' : ' hidden') + '></video>'
    + (ms.camOn ? '' : '<span class="ms-avatar">' + ICON.cam + '</span>') + '<i class="ms-dot" aria-hidden="true"></i></span>'
    + '<span class="ms-dev-text"><span class="ms-dev-top"><b>' + esc(camTitle) + '</b>' + camBadge + '</span><small>' + esc(camSub) + '</small></span></button>'
    + (ms.camError ? '<p class="ms-dev-info" data-mock-cam-notice>' + esc(ms.camError) + '</p>' : '')
    + '<p class="ms-device-note">' + esc(t('mock.dev.note')) + '</p>';
}

function resumableBannerHTML() {
  const snap = typeof hooks.getResumableInterview === 'function' ? hooks.getResumableInterview() : null;
  if (!snap || !snap.sessionId) return '';
  const co = String((snap.j && (snap.j.company || snap.j.c)) || '').trim();
  const title = String((snap.j && snap.j.title) || t('mock.defaultTitle')).trim();
  const label = [co, title].filter(Boolean).join(' · ');
  return '<div class="ms-resume-bar" data-mock-resumable>'
    + '<div class="ms-resume-main"><b>' + esc(t('mock.resumable.title', { id: snap.sessionId })) + '</b>'
    + '<span>' + esc(t('mock.resumable.meta', { label, current: snap.currentRound || 1, total: snap.totalRounds || 1 })) + '</span></div>'
    + '<div class="ms-resume-acts">'
    + '<button type="button" class="btn-lime ms-resume-go" data-mock-resume-session>' + esc(t('mock.resumable.resume')) + '</button>'
    + '<button type="button" class="btn-ghost ms-resume-end" data-mock-finish-session>' + esc(t('mock.resumable.finish')) + '</button>'
    + '<button type="button" class="ms-rep-btn" data-mock-discard-session>' + esc(t('mock.resumable.dismiss')) + '</button>'
    + '</div></div>';
}

function historyHTML() {
  const resumeBar = resumableBannerHTML();
  if (isGuestSession() || (!ms.history.length && !resumeBar)) return { hidden: true, html: '' };
  const rows = ms.history.slice(0, 8).map((item) => {
    const dt = item.created_at ? String(item.created_at).slice(0, 10) : '';
    const hasReport = item.has_report !== false && (Boolean(item.report_grade) || typeof item.overall_score === 'number' || item.has_report === true);
    const score = typeof item.overall_score === 'number'
      ? t('mock.history.scorePts', { score: fmtNum(item.overall_score) })
      : (hasReport ? t('mock.history.evaluated') : t('mock.history.pendingReport'));
    const gradePart = hasReport ? (' · ' + esc(item.report_grade || 'B')) : '';
    const titleSuffix = item.job_title ? (' · ' + item.job_title) : '';
    return '<div class="ms-rep-row"><div class="ms-rep-main"><b>' + esc((item.target_company || t('mock.defaultTitle')) + titleSuffix) + '</b>'
      + '<span>' + esc(item.mode === 'gauntlet' ? t('mock.history.modeGauntlet') : t('mock.mode.singleShort')) + gradePart + ' · ' + esc(score) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<div class="ms-rep-acts">'
      + (Number(item.job_id) > 0 ? '<button type="button" class="ms-rep-btn jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">' + esc(t('mock.jobInfoBtn')) + '</button>' : '')
      + '<button type="button" class="ms-rep-btn" data-mock-history-id="' + esc(String(item.id)) + '">' + esc(hasReport ? t('mock.history.viewReport') : t('mock.history.genReport')) + '</button></div></div>';
  }).join('');
  const histSection = ms.history.length ? ('<div class="ms-rep-head">' + esc(t('mock.history.recentTitle')) + '</div>' + rows) : '';
  return { hidden: false, html: resumeBar + histSection };
}

function creditsText() {
  const c = window.LXR && window.LXR.credits;
  const payload = c && c.data ? c.data : c;
  const balance = payload && payload.balance != null ? Number(payload.balance) : NaN;
  if (!Number.isFinite(balance)) return esc(t('mock.credits.unknown'));
  const prices = Array.isArray(payload && payload.prices) ? payload.prices : [];
  const ivRule = prices.find((p) => p && p.metric === 'interview_minute');
  const rate = ivRule && Number(ivRule.creditCost) > 0 ? Math.round(Number(ivRule.creditCost)) : 10;
  const rounded = Math.abs(balance - Math.round(balance)) < 1e-6 ? Math.round(balance) : Math.round(balance * 100) / 100;
  const displayBal = fmtNum(rounded, { maximumFractionDigits: 2 });
  return esc(t('mock.credits.prefix')) + ' <b>' + esc(displayBal) + '</b> · ' + esc(t('mock.credits.rate', { rate: fmtNum(rate) }));
}

function paintTopPills() {
  const queue = $('#mockQueuePill');
  if (queue) {
    const running = Array.isArray(state.que && state.que.mock) && state.que.mock.some((x) => x && x.s === 'run');
    queue.innerHTML = '<i></i>' + esc(running ? t('mock.pill.queueBusy') : t('mock.pill.queueIdle'));
    queue.classList.toggle('busy', running);
  }
  const device = $('#mockDevicePill');
  if (device) {
    const ok = ms.micState === 'ready';
    device.innerHTML = '<i></i>' + esc(ok ? t('mock.pill.devOk') : ms.micState === 'blocked' ? t('mock.pill.devBlocked') : t('mock.pill.devIdle'));
    device.classList.toggle('ok', ok);
  }
  const credit = $('#mockCreditPill');
  if (credit) credit.innerHTML = creditsText();
}

window.addEventListener('lxr:credits', () => {
  if ($('#mockCreditPill')) paintTopPills();
});
window.addEventListener('lxr:mock-resumable', () => {
  renderMockSetup();
});
onLocaleChange(() => {
  if (!ms.languageTouched) ms.language = isEn() ? 'en' : 'zh';
  if (ms.micErrorKey) ms.micError = t(ms.micErrorKey);
  if (ms.camErrorKey) ms.camError = t(ms.camErrorKey);
  paintTopPills();
  renderMockSetup();
  if (pickModal.open) renderMockPickModal();
});

/* ---------------------------------------------------------------- Full View */

function targetJobCardHTML() {
  const j = ms.selectedJob;
  if (!j) {
    return '<div class="ms-target-empty">'
      + '<div><b>' + esc(t('mock.setup.noJobTitle')) + '</b><p>' + esc(t('mock.setup.noJobDesc')) + '</p></div>'
      + '<div class="ms-target-acts">'
      + '<button type="button" class="btn-ghost" data-mock-back-list>' + esc(t('mock.setup.backList')) + '</button>'
      + '<button type="button" class="btn-lime" data-mock-custom>' + esc(t('mock.setup.pickFromLibrary')) + '</button>'
      + '</div></div>';
  }
  const company = String(j.company || j.c || ms.selectedCompany || '').trim();
  const title = String(j.title || t('mock.targetJobFallback')).trim();
  const city = String(j.city || j.region || '').trim();
  const srcLabel = ms.entrySource === 'company' ? t('mock.setup.srcCompany') : t('mock.setup.srcQueue');
  const swapLabel = ms.entrySource === 'company' ? t('mock.setup.swapCompany') : t('mock.setup.swapQueue');
  return '<div class="ms-target-card">'
    + '<div class="ms-target-main">'
    + companyAvatarHTML(company || title, 'ms-target-tile', j)
    + '<div class="ms-target-info">'
    + '<div class="ms-target-top"><h2>' + esc(title) + '</h2><span class="ms-src-tag">' + esc(srcLabel) + '</span></div>'
    + '<div class="ms-target-meta">' + esc([company, city].filter(Boolean).join(' · ') || t('mock.targetJobFallback')) + '</div>'
    + dnaHintHTML()
    + '</div></div>'
    + '<div class="ms-target-acts">'
    + (Number(j.id) > 0 ? '<button type="button" class="btn-ghost ms-target-swap jinfo-btn" data-job-info="' + esc(String(j.id)) + '">' + esc(t('mock.jobInfoBtn')) + '</button>' : '')
    + '<button type="button" class="btn-ghost ms-target-swap" data-mock-change-job>' + esc(swapLabel) + '</button>'
    + '</div>'
    + '</div>';
}

function roundsFieldHTML() {
  if (ms.mode === 'gauntlet') {
    return selectField({
      id: 'msRoundsSel', icon: ICON.timer, value: String(ms.totalRounds), label: t('mock.setup.roundsLabel'),
      options: [2, 3, 4].map((n) => ({ value: String(n), text: t('mock.setup.roundsClassic', { n }) })),
    });
  }
  return '<div class="ms-static-field" aria-label="' + esc(t('mock.setup.roundsLabel')) + '">'
    + '<span class="ms-ic">' + ICON.timer + '</span>'
    + '<div><b>' + esc(t('mock.setup.singleRoundTitle')) + '</b><small>' + esc(t('mock.setup.singleRoundSub')) + '</small></div></div>';
}

export function renderMockSetup() {
  syncMockDetailClass();
  const reports = historyHTML();
  const repRoot = $('#msReports');
  if (repRoot) {
    repRoot.hidden = reports.hidden;
    repRoot.innerHTML = reports.html;
    if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
  }
  const root = $('#mockSetup');
  if (!root || !ms.detailOpen) return;
  syncMockSetupState();
  const confirmed = getConfirmedResumes(), hasConfirmed = confirmed.length > 0;
  const isHydratingJob = Boolean(ms.selectedJob && ms.selectedJob.hydrating);
  const canStartBase = Boolean(hasConfirmed && ms.resumeId && ms.selectedJob && !isHydratingJob);
  const canStart = Boolean(canStartBase && ms.micState === 'ready');
  const startReason = !hasConfirmed ? t('mock.setup.reasonNoResume')
    : !ms.selectedJob ? t('mock.setup.reasonNoJob')
      : isHydratingJob ? t('mock.setup.reasonHydrating')
        : ms.micState !== 'ready' ? t('mock.setup.reasonNoMic') : '';

  const selResume = activeResumeSelection();
  const resumeIndHTML = !hasConfirmed ? ''
    : selResume.kind === 'ats_job'
      ? '<span class="ms-ver-ind is-ats"><i></i>' + esc(t('mock.setup.indAtsJob')) + '</span>'
      : selResume.kind === 'ats_other'
        ? '<span class="ms-ver-ind is-ats-other"><i></i>' + esc(t('mock.setup.indAtsOther')) + '</span>'
        : '<span class="ms-ver-ind is-orig"><i></i>' + esc(t('mock.setup.indOrig')) + '</span>';

  const langOptions = isEn()
    ? [{ value: 'en', text: t('mock.lang.en') }, { value: 'zh', text: t('mock.lang.zh') }]
    : [{ value: 'zh', text: t('mock.lang.zh') }, { value: 'en', text: t('mock.lang.en') }];

  root.innerHTML = '<section class="card ms-stage ms-stage-v2">'
    + resumableBannerHTML()
    + targetJobCardHTML()
    + '<div class="ms-grid2">'
    + '<section class="ms-pane">'
    + '<div class="ms-pane-h"><span class="ms-num">1</span><h3>' + esc(t('mock.setup.pane1Title')) + '</h3></div>'
    + '<div class="ms-field-group"><div class="ms-flbl-row"><label class="ms-flbl">' + esc(t('mock.setup.resumeLabel')) + '</label>' + resumeIndHTML + '</div>' + resumeFieldHTML() + '</div>'
    + '<div class="ms-opts">'
    + '<div class="ms-field-group"><label class="ms-flbl">' + esc(t('mock.setup.modeLabel')) + '</label>' + selectField({
      id: 'msModeSel', icon: ICON.trophy, value: ms.mode, label: t('mock.setup.modeLabel'),
      options: [
        { value: 'single', text: t('mock.setup.modeSingle'), desc: t('mock.setup.modeSingleDesc') },
        { value: 'gauntlet', text: t('mock.setup.modeGauntlet'), desc: t('mock.setup.modeGauntletDesc') },
      ],
    }) + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">' + esc(t('mock.setup.roundsLabel')) + '</label>' + roundsFieldHTML() + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">' + esc(t('mock.setup.langLabel')) + '</label>' + selectField({
      id: 'msLangSel', icon: ICON.globe, value: ms.language, label: t('mock.setup.langLabel'),
      options: langOptions,
    }) + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">' + esc(t('mock.setup.focusLabel')) + '</label>' + selectField({
      id: 'msTypeSel', icon: ICON.compass, value: ms.interviewType, label: t('mock.setup.focusLabel'),
      options: [
        { value: 'mixed', text: t('mock.type.mixed'), desc: t('mock.type.mixedDesc') },
        { value: 'technical', text: t('mock.type.technical'), desc: t('mock.type.technicalDesc') },
        { value: 'behavioral', text: t('mock.type.behavioral'), desc: t('mock.type.behavioralDesc') },
        { value: 'case', text: t('mock.type.caseFull'), desc: t('mock.type.caseDesc') },
        { value: 'hr', text: t('mock.type.hr'), desc: t('mock.type.hrDesc') },
      ],
    }) + '</div>'
    + '</div>'
    + '</section>'
    + '<section class="ms-pane">'
    + '<div class="ms-pane-h"><span class="ms-num">2</span><h3>' + esc(t('mock.setup.pane2Title')) + '</h3></div>'
    + deviceHTML()
    + '</section>'
    + '</div>'
    + '<footer class="ms-footer">'
    + '<div class="ms-footer-note"><span>' + esc(t('mock.setup.footerNote')) + '</span>'
    + (startReason ? '<span class="ms-cta-reason">' + esc(startReason) + '</span>' : '') + '</div>'
    + '<div class="ms-footer-acts">'
    + (ms.micState !== 'ready'
      ? '<button type="button" class="btn-ghost ms-start-text" data-mock-start-text'
        + (canStartBase ? '' : ' disabled') + '>' + esc(t('mock.setup.startTextOnly')) + '</button>'
      : '')
    + '<button type="button" class="btn-lime ms-start-v2" data-mock-start-configured'
    + (canStart ? '' : ' disabled') + '><span class="ms-start-ic">' + ICON.spark + '</span>'
    + esc(ms.camOn ? t('mock.setup.startAv') : t('mock.setup.startVoice')) + '</button>'
    + '</div>'
    + '</footer>'
    + '</section>';

  paintTopPills();
  wireMockLogos(root);
  const creditState = window.LXR && window.LXR.credits;
  if (!creditState && !ms.creditFetching && window.LXR && typeof window.LXR.refreshCredits === 'function') {
    ms.creditFetching = true;
    window.LXR.refreshCredits().then(() => { ms.creditFetching = false; paintTopPills(); }).catch(() => { ms.creditFetching = false; });
  }

  if (ms.camOn && testCamStream) {
    const v = $('#mockSetupCam');
    if (v && v.srcObject !== testCamStream) { v.srcObject = testCamStream; v.play().catch(() => {}); }
  }
}

/* ---------------------------------------------------------------- 交互 */

function closeMenu() {
  if (!ms.menu) return;
  ms.menu = '';
  const wrap = $('#mockSetup .ms-resume');
  if (wrap) {
    wrap.removeAttribute('data-open');
    const btn = wrap.querySelector('.ms-resume-btn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    const pop = wrap.querySelector('.ms-menu');
    if (pop) pop.remove();
    return;
  }
  renderMockSetup();
}

export function handleMockSetupClick(e) {
  if (e.target.closest('[data-mock-back-list]')) {
    closeMockDetail();
    return true;
  }
  if (e.target.closest('[data-mockpick-close]')) {
    closeMockPickModal();
    return true;
  }
  if (e.target.closest('[data-mpick-more]')) {
    pickModal.companyLimit += 120;
    renderMockPickModal();
    return true;
  }
  const coBtn = e.target.closest('[data-mpick-co]');
  if (coBtn) {
    loadPickCompanyJobs(coBtn.dataset.mpickCo || '');
    return true;
  }
  const jobBtn = e.target.closest('[data-mpick-job]');
  if (jobBtn) {
    const id = String(jobBtn.dataset.mpickJob || '');
    pickModal.selectedJob = pickModal.jobs.find((j) => String(j.id) === id) || null;
    renderMockPickModal();
    return true;
  }
  if (e.target.closest('[data-mock-change-job]')) {
    if (ms.entrySource === 'company') openMockPickModal();
    else closeMockDetail();
    return true;
  }
  if (e.target.closest('#mockPickConfirm')) {
    if (!pickModal.selectedJob) return true;
    ms.entrySource = 'company';
    ms.tab = 'company';
    ms.selectedCompany = pickModal.company || pickModal.selectedJob.company || '';
    ms.companyJobs = pickModal.jobs.slice();
    ms.selectedJob = pickModal.selectedJob;
    ms.manualResumePickJobKey = '';
    closeMockPickModal();
    ensureMockSetupLoaded();
    ms.detailOpen = true;
    syncMockDetailClass();
    renderMockSetup();
    if (ms.selectedCompany) loadDnaPreview(ms.selectedCompany);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err) {}
    return true;
  }
  if (e.target.closest('#mockCustomOpen') || e.target.closest('[data-mock-custom]')) {
    openMockPickModal();
    return true;
  }
  if (e.target.closest('#mockOpenStudio')) {
    openMockDetail();
    return true;
  }
  const tabBtn = e.target.closest('[data-mock-tab]');
  if (tabBtn) {
    ms.tab = tabBtn.dataset.mockTab === 'company' ? 'company' : 'favorites';
    if (ms.tab === 'company' && !ms.companyJobs.length && ms.selectedCompany) loadCompanyJobs(ms.selectedCompany);
    else {
      const list = ms.tab === 'favorites' ? ms.favorites : ms.companyJobs;
      if (list.length) { ms.selectedJob = list[0]; loadDnaPreview(ms.selectedJob.company || ms.selectedCompany); }
      renderMockSetup();
    }
    return true;
  }
  const menuBtn = e.target.closest('[data-ms-menu]');
  if (menuBtn) {
    ms.menu = ms.menu === menuBtn.dataset.msMenu ? '' : menuBtn.dataset.msMenu;
    renderMockSetup();
    return true;
  }
  const pick = e.target.closest('[data-ms-pick]');
  if (pick) {
    const kind = pick.dataset.msPick;
    if (kind === 'resume-opt') {
      ms.optimizationId = String(pick.dataset.msValue || '');
      if (pick.dataset.msResumeId) ms.resumeId = String(pick.dataset.msResumeId);
      ms.manualResumePickJobKey = selectedJobIdentityKey(ms.selectedJob) || 'manual';
    } else if (kind === 'resume-orig' || kind === 'resume') {
      ms.optimizationId = '';
      ms.resumeId = String(pick.dataset.msValue || '');
      ms.manualResumePickJobKey = selectedJobIdentityKey(ms.selectedJob) || 'manual';
    }
    ms.menu = '';
    renderMockSetup();
    return true;
  }
  const useJobAts = e.target.closest('[data-mock-use-job-ats]');
  if (useJobAts) {
    const optId = String(useJobAts.dataset.mockUseJobAts || '');
    const hit = availableAtsOptimizations().find((o) => o.optId === optId);
    if (hit) {
      ms.optimizationId = hit.optId;
      ms.resumeId = hit.resumeId;
      ms.manualResumePickJobKey = selectedJobIdentityKey(ms.selectedJob) || 'manual';
      ms.menu = '';
      renderMockSetup();
      toast(t('mock.toast.switchedJobAts'));
    }
    return true;
  }
  const viewAtsOpt = e.target.closest('[data-mock-view-ats-opt]');
  if (viewAtsOpt) {
    const optId = String(viewAtsOpt.dataset.mockViewAtsOpt || '');
    const hit = availableAtsOptimizations().find((o) => o.optId === optId);
    if (hit && hit.record && typeof hooks.openHistoryOpt === 'function') {
      stopPreflightMedia();
      hooks.openHistoryOpt(hit.record);
      return true;
    }
  }
  if (e.target.closest('[data-mock-go-ats]')) {
    if (!ms.selectedJob) return true;
    stopPreflightMedia();
    const jobCompany = String(ms.selectedJob.company || ms.selectedCompany || '').trim();
    const jobTitle = String(ms.selectedJob.title || '').trim();
    const queueKey = jobCompany && jobTitle ? (jobCompany + '|' + jobTitle) : '';
    if (typeof hooks.openAtsForMockTarget === 'function') {
      hooks.openAtsForMockTarget({
        job: ms.selectedJob,
        resumeId: ms.resumeId,
        jobKey: queueKey,
      });
    } else if (typeof hooks.go === 'function') {
      hooks.go('diag');
    }
    return true;
  }
  if (ms.menu && !e.target.closest('.ms-resume')) closeMenu();
  if (e.target.closest('[data-mock-mic-test]')) { runMicPreflight(); return true; }
  if (e.target.closest('[data-mock-cam-toggle]')) { toggleCamPreflight(); return true; }
  if (e.target.closest('[data-mock-resume-session]')) {
    if (typeof hooks.resumeSavedInterview === 'function') hooks.resumeSavedInterview();
    return true;
  }
  if (e.target.closest('[data-mock-finish-session]')) {
    if (typeof hooks.finishSavedInterview === 'function') hooks.finishSavedInterview();
    return true;
  }
  if (e.target.closest('[data-mock-discard-session]')) {
    if (typeof hooks.discardSavedInterview === 'function') hooks.discardSavedInterview();
    return true;
  }
  if (e.target.closest('[data-mock-start-text]')) {
    if (!ms.resumeId || !ms.selectedJob || ms.selectedJob.hydrating) return true;
    const selT = activeResumeSelection();
    const resumeNameT = selT.name || '';
    const dnaCompanyT = String(ms.dnaCompany || '').trim();
    const jobCompanyT = String(ms.selectedJob.company || ms.selectedCompany || '').trim();
    const focusAreasT = (ms.dna && dnaCompanyT && dnaCompanyT === jobCompanyT && Array.isArray(ms.dna.focusAreas))
      ? ms.dna.focusAreas.map((f) => (f && f.dimension ? String(f.dimension) : '')).filter(Boolean)
      : [];
    const jobTitleT = String(ms.selectedJob.title || '').trim();
    const queueKeyT = jobCompanyT && jobTitleT ? (jobCompanyT + '|' + jobTitleT) : '';
    stopPreflightMedia();
    if (typeof hooks.startConfiguredMock === 'function') {
      hooks.startConfiguredMock({
        resumeId: Number(selT.resumeId || ms.resumeId),
        optimizationId: selT.optimizationId ? Number(selT.optimizationId) : null,
        resumeSourceKind: selT.optimizationId ? 'ats_optimized' : 'original',
        resumeVersionKind: selT.kind,
        resumeVersionTag: selT.kind === 'ats_job' ? t('mock.resumeTag.ats') : selT.kind === 'ats_other' ? t('mock.resumeTag.atsOther') : t('mock.resumeTag.original'),
        job: ms.selectedJob, k: queueKeyT, mode: ms.mode,
        totalRounds: ms.mode === 'gauntlet' ? Number(ms.totalRounds) : 1,
        language: ms.language, interviewType: ms.interviewType, camEnabled: false, textOnly: true,
        micDeviceId: '', focusAreas: focusAreasT, resumeName: resumeNameT,
      });
    }
    return true;
  }
  if (e.target.closest('[data-mock-start-configured]')) {
    if (!ms.resumeId || !ms.selectedJob || ms.selectedJob.hydrating || ms.micState !== 'ready') return true;
    const camEnabled = ms.camOn;
    const selC = activeResumeSelection();
    const resumeName = selC.name || '';
    // 企业面试基因是按「当前选中岗位所属公司」加载的：公司和岗位对不上时不要把别的公司维度带进面试间。
    const dnaCompany = String(ms.dnaCompany || '').trim();
    const jobCompany = String(ms.selectedJob.company || ms.selectedCompany || '').trim();
    const focusAreas = (ms.dna && dnaCompany && dnaCompany === jobCompany && Array.isArray(ms.dna.focusAreas))
      ? ms.dna.focusAreas.map((f) => (f && f.dimension ? String(f.dimension) : '')).filter(Boolean)
      : [];
    const jobTitle = String(ms.selectedJob.title || '').trim();
    const queueKey = jobCompany && jobTitle ? (jobCompany + '|' + jobTitle) : '';
    stopPreflightMedia();
    if (typeof hooks.startConfiguredMock === 'function') {
      hooks.startConfiguredMock({
        resumeId: Number(selC.resumeId || ms.resumeId),
        optimizationId: selC.optimizationId ? Number(selC.optimizationId) : null,
        resumeSourceKind: selC.optimizationId ? 'ats_optimized' : 'original',
        resumeVersionKind: selC.kind,
        resumeVersionTag: selC.kind === 'ats_job' ? t('mock.resumeTag.ats') : selC.kind === 'ats_other' ? t('mock.resumeTag.atsOther') : t('mock.resumeTag.original'),
        job: ms.selectedJob, k: queueKey, mode: ms.mode,
        totalRounds: ms.mode === 'gauntlet' ? Number(ms.totalRounds) : 1,
        language: ms.language, interviewType: ms.interviewType, camEnabled,
        micDeviceId: ms.micDeviceId || getPreferredMicDeviceId() || '',
        focusAreas, resumeName,
      });
    }
    return true;
  }
  const histBtn = e.target.closest('[data-mock-history-id]');
  if (histBtn && typeof hooks.openHistoryInterview === 'function') { hooks.openHistoryInterview(histBtn.dataset.mockHistoryId); return true; }
  return false;
}

export function bindMockSetupInputs() {
  const pickBody = $('#mockPickBody');
  if (pickBody && pickBody.dataset.bound !== '1') {
    pickBody.dataset.bound = '1';
    pickBody.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'mpickCoSearch') {
        pickModal.query = e.target.value || '';
        pickModal.companyLimit = 80;
        renderMockPickModal();
      } else if (e.target && e.target.id === 'mpickJobSearch') {
        pickModal.jobQuery = e.target.value || '';
        renderMockPickModal();
      }
    });
  }
  const root = $('#mockSetup');
  if (!root || root.dataset.bound === '1') return;
  root.dataset.bound = '1';
  root.addEventListener('change', (e) => {
    const id = e.target && e.target.id;
    if (id === 'msCompanySel') { loadCompanyJobs(e.target.value); return; }
    if (id === 'msJobSel') {
      const list = ms.tab === 'favorites' ? ms.favorites : ms.companyJobs;
      ms.selectedJob = list.find((j) => String(j.id) === String(e.target.value)) || null;
      if (ms.selectedJob) loadDnaPreview(ms.selectedJob.company || ms.selectedCompany);
    } else if (id === 'msModeSel') {
      ms.mode = e.target.value === 'gauntlet' ? 'gauntlet' : 'single';
      ms.totalRounds = ms.mode === 'gauntlet' ? Math.max(2, Number(ms.totalRounds) || 2) : 1;
    } else if (id === 'msRoundsSel') ms.totalRounds = Number(e.target.value) || 2;
    else if (id === 'msLangSel') {
      ms.language = e.target.value === 'en' ? 'en' : 'zh';
      ms.languageTouched = true;
    }
    else if (id === 'msTypeSel') ms.interviewType = e.target.value || 'mixed';
    else if (id === 'msMicSel') {
      ms.micDeviceId = String(e.target.value || '');
      setPreferredMicDeviceId(ms.micDeviceId);
      runMicPreflight(ms.micDeviceId);
      return;
    }
    renderMockSetup();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ms.menu) { closeMenu(); e.stopPropagation(); }
  });
}
