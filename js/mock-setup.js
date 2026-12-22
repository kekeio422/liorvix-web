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
  mode: 'single', totalRounds: 3, language: 'zh', interviewType: 'mixed',
  dna: null, dnaLoading: false, dnaCompany: '', micState: 'idle', micError: '',
  micDevices: [], micDeviceId: getPreferredMicDeviceId(), micDeviceLabel: '', micHeardSpeech: false,
  vadReady: false, micLevel: 0, camOn: false, camLabel: '', camError: '',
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
  const coCountTxt = q ? filteredCos.length + ' / ' + allCos.length + ' 家' : allCos.length + ' 家公司';

  const visibleCos = filteredCos.slice(0, pickModal.companyLimit);
  const restCos = filteredCos.length - visibleCos.length;
  const cosHTML = pickModal.loadingCos
    ? '<div class="mpick-empty">正在加载公司列表…</div>'
    : !filteredCos.length
      ? '<div class="mpick-empty">没有匹配的公司，换个关键词试试</div>'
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
        ? '<button type="button" class="mpick-more" data-mpick-more>显示更多公司（还有 ' + restCos + ' 家）</button>'
        : '');

  const jq = pickModal.jobQuery.trim().toLowerCase();
  const visibleJobs = pickModal.jobs.filter((j) => {
    if (!jq) return true;
    const hay = [j.title, j.city, j.region, j.level].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(jq);
  });

  let jobsHTML = '';
  if (!pickModal.company) {
    jobsHTML = '<div class="mpick-empty">在左侧点选一家目标公司，查看可模拟岗位</div>';
  } else if (pickModal.loadingJobs) {
    jobsHTML = '<div class="mpick-empty">正在读取「' + esc(pickModal.company) + '」在招岗位…</div>';
  } else if (!pickModal.jobs.length) {
    jobsHTML = '<div class="mpick-empty">「' + esc(pickModal.company) + '」暂无可选岗位，可切换其他公司</div>';
  } else if (!visibleJobs.length) {
    jobsHTML = '<div class="mpick-empty">没有匹配的岗位，换个关键词试试</div>';
  } else {
    const selId = pickModal.selectedJob ? String(pickModal.selectedJob.id) : '';
    jobsHTML = visibleJobs.map((j) => {
      const id = String(j.id || '');
      const on = id && id === selId;
      const meta = [j.city || j.region || '', j.level || ''].filter(Boolean).join(' · ');
      return '<button type="button" class="mpick-job' + (on ? ' on' : '') + '" data-mpick-job="' + esc(id) + '">'
        + '<div class="mpick-job-txt"><b>' + esc(j.title || '目标岗位') + '</b>'
        + (meta ? '<span>' + esc(meta) + '</span>' : '') + '</div>'
        + '<i>' + (on ? '已选' : '选择') + '</i></button>';
    }).join('');
  }

  const showJobSearch = pickModal.jobs.length > 5 || Boolean(pickModal.jobQuery);
  const rightMeta = !pickModal.company ? '未选择公司'
    : pickModal.loadingJobs ? '加载中…'
      : (pickModal.jobs.length + ' 个岗位');

  const active = document.activeElement;
  const preserveInput = active && (active.id === 'mpickCoSearch' || active.id === 'mpickJobSearch');
  if (!preserveInput || !body.querySelector('.mpick-split')) {
    body.innerHTML = '<div class="mpick-split">'
      + '<div class="mpick-left">'
      + '<div class="mpick-pane-top">'
      + '<div class="mpick-sbox">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
      + '<input id="mpickCoSearch" type="search" value="' + esc(pickModal.query) + '" placeholder="搜索公司…" autocomplete="off" aria-label="搜索公司" />'
      + '</div>'
      + '<div class="mpick-pane-meta"><span id="mpickCoCount">' + esc(coCountTxt) + '</span></div>'
      + '</div>'
      + '<div class="mpick-co-list" id="mpickCosWrap" role="listbox" aria-label="公司列表">' + cosHTML + '</div>'
      + '</div>'
      + '<div class="mpick-right">'
      + '<div class="mpick-pane-top mpick-right-top">'
      + '<div class="mpick-rhead"><div class="mpick-rhead-co" id="mpickRightCoWrap">'
      + (pickModal.company ? companyAvatarHTML(pickModal.company, 'mpick-rhead-av', pickModal.jobs[0]) : '')
      + '<b id="mpickRightCo">' + esc(pickModal.company || '选择岗位') + '</b></div>'
      + '<span id="mpickRightMeta">' + esc(rightMeta) + '</span></div>'
      + '<div class="mpick-sbox sm" id="mpickJobSearchWrap"' + (showJobSearch ? '' : ' hidden') + '>'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
      + '<input id="mpickJobSearch" type="search" value="' + esc(pickModal.jobQuery) + '" placeholder="筛选岗位…" autocomplete="off" aria-label="筛选岗位" />'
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
        + '<b id="mpickRightCo">' + esc(pickModal.company || '选择岗位') + '</b>';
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
      sumEl.innerHTML = '已选：<b>' + esc([co, pickModal.selectedJob.title].filter(Boolean).join(' · ')) + '</b>';
    } else {
      sumEl.textContent = '请先选择公司与岗位';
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
    return { before, after, label: 'ATS ' + before + ' → ' + after + ' 分' + dTxt };
  }
  if (after != null) return { before: null, after, label: 'ATS ' + after + ' 分' };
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
    const baseName = baseResume.name || baseResume.file_name || ('简历 #' + rId);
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
    if (co && co !== '未知公司' && window.LXR && typeof window.LXR.interviewJobs === 'function') {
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
        toast('未找到该岗位的在招编号（可能已下线），可直接点「从公司库选岗」');
      }).catch(() => {
        toast('暂未获取到该岗位信息，可直接点「从公司库选岗」');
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
    title: title || ('正在加载岗位 #' + id + '…'),
    company: company || (title ? '' : '正在同步岗位信息'),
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
          title: realTitle || '目标岗位',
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
          toast('该岗位已下线，无法开始模拟，已返回列表');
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
    ms.micState = 'blocked'; ms.micError = '当前浏览器不支持麦克风采集，请升级 Chrome / Edge。';
    renderMockSetup(); return;
  }
  const wantId = String(preferredId != null ? preferredId : (ms.micDeviceId || getPreferredMicDeviceId() || '')).trim();
  ms.micState = 'checking'; ms.micError = ''; ms.micHeardSpeech = false; ms.micLevel = 0;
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
          if (ttl) ttl.textContent = '麦克风收音正常 · 已检测到清晰人声 ✓';
          const sub = $('#mockMicSub');
          if (sub) sub.textContent = (ms.micDeviceLabel ? '当前设备：' + ms.micDeviceLabel + ' · ' : '') + '音量反馈正常';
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
    ms.micError = (name === 'NotAllowedError' || name === 'PermissionDeniedError')
      ? '麦克风权限被拒绝：请在浏览器地址栏允许麦克风权限后重新检测。'
      : '未检测到可用麦克风：请连接耳机/麦克风设备并授权后再进入全真面试。';
    renderMockSetup();
  }
}

async function toggleCamPreflight() {
  if (ms.camOn) {
    if (testCamStream) { testCamStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testCamStream = null; }
    ms.camOn = false; ms.camError = ''; ms.camLabel = ''; renderMockSetup(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ms.camError = '当前浏览器不支持摄像头预览，不影响面试（仅麦克风为必需项）'; renderMockSetup(); return;
  }
  try {
    testCamStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' } });
    ms.camOn = true; ms.camError = '';
    const track = testCamStream.getVideoTracks()[0];
    ms.camLabel = (track && track.label ? String(track.label) : '').slice(0, 40);
    renderMockSetup();
    const video = $('#mockSetupCam');
    if (video) { video.srcObject = testCamStream; video.play().catch(() => {}); }
  } catch {
    ms.camOn = false; ms.camError = '摄像头未授权或未能打开，不影响开始面试——只要麦克风检测通过即可直接进入语音面试。'; renderMockSetup();
  }
}

/* ---------------------------------------------------------------- 渲染组件 */

function resumeOptions() {
  return getConfirmedResumes().map((r) => {
    const id = resumeNumericId(r);
    const name = r.name || r.file_name || ('简历 #' + id);
    const size = r.fileSize || r.file_size;
    const meta = size ? (Number(size) / (1024 * 1024)).toFixed(2) + ' MB · 分层已确认' : '分层已确认';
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
    return '<div class="ms-warn"><span>还没有已确认分层的简历</span>'
      + '<button type="button" class="ms-warn-btn" data-go="resume">去确认简历</button></div>';
  }
  const open = ms.menu === 'resume';
  const isAtsJob = sel.kind === 'ats_job';
  const isAtsOther = sel.kind === 'ats_other';
  const isAts = isAtsJob || isAtsOther;
  const bestJobOpt = sel.jobOpts[0] || null;
  const jobTitle = String((ms.selectedJob && ms.selectedJob.title) || '当前岗位').trim();

  const btnCls = isAtsJob ? 'is-ats' : isAtsOther ? 'is-ats-other' : 'is-orig';
  const badgeIcon = isAts ? ICON.spark : ICON.file;
  const versionPill = isAtsJob
    ? '<span class="ms-ver-tag is-ats">ATS 优化版 · 本岗位</span>'
    : isAtsOther
      ? '<span class="ms-ver-tag is-ats-other">ATS 优化版 · 其他岗位</span>'
      : '<span class="ms-ver-tag is-orig">原始简历</span>';

  let subMeta = '';
  if (isAtsJob && sel.opt) {
    subMeta = [
      '针对本岗位优化',
      sel.opt.scoreLabel,
      sel.opt.dateStr ? '更新于 ' + sel.opt.dateStr : '',
    ].filter(Boolean).join(' · ');
  } else if (isAtsOther && sel.opt) {
    subMeta = [
      sel.opt.targetLabel ? '原针对「' + sel.opt.targetLabel + '」优化' : '针对其他岗位优化',
      sel.opt.scoreLabel,
      sel.opt.dateStr,
    ].filter(Boolean).join(' · ');
  } else {
    subMeta = bestJobOpt
      ? '原始上传文件 · 本岗位已有 ATS 优化版'
      : '原始上传文件 · 尚未针对本岗位做 ATS 优化';
  }

  let menuHTML = '';
  if (open) {
    const groups = [];
    if (sel.jobOpts.length) {
      groups.push(
        '<div class="ms-menu-grp is-ats">推荐 · 本岗位 ATS 优化版</div>'
        + sel.jobOpts.map((o) => {
          const on = sel.optimizationId === o.optId;
          const meta = [o.scoreLabel || '已针对本岗位改写', o.dateStr ? '更新于 ' + o.dateStr : ''].filter(Boolean).join(' · ');
          return '<button type="button" role="option" class="ms-menu-item is-ats' + (on ? ' on' : '') + '"'
            + ' data-ms-pick="resume-opt" data-ms-value="' + esc(o.optId) + '" data-ms-resume-id="' + esc(o.resumeId) + '"'
            + ' aria-selected="' + (on ? 'true' : 'false') + '">'
            + '<span class="ms-mi-ic is-ats">' + ICON.spark + '</span>'
            + '<span class="ms-resume-main">'
            + '<span class="ms-resume-title-row"><b>' + esc(o.baseName) + '</b><span class="ms-ver-tag is-ats">ATS 优化</span></span>'
            + '<small>' + esc(meta) + '</small>'
            + '</span>'
            + (on ? '<span class="ms-tag-ok">当前</span>' : '')
            + '</button>';
        }).join(''),
      );
    }

    groups.push(
      '<div class="ms-menu-grp">原始简历（未针对本岗位优化）</div>'
      + sel.originals.map((o) => {
        const on = !sel.optimizationId && sel.resumeId === o.id;
        const hasJobOpt = sel.jobOpts.some((opt) => opt.resumeId === o.id);
        const meta = hasJobOpt ? '原始文件 · 已有本岗位 ATS 优化版' : ('原始文件 · ' + o.meta);
        return '<button type="button" role="option" class="ms-menu-item is-orig' + (on ? ' on' : '') + '"'
          + ' data-ms-pick="resume-orig" data-ms-value="' + esc(o.id) + '" aria-selected="' + (on ? 'true' : 'false') + '">'
          + '<span class="ms-mi-ic is-orig">' + ICON.file + '</span>'
          + '<span class="ms-resume-main">'
          + '<span class="ms-resume-title-row"><b>' + esc(o.name) + '</b><span class="ms-ver-tag is-orig">原始简历</span></span>'
          + '<small>' + esc(meta) + '</small>'
          + '</span>'
          + (on ? '<span class="ms-tag-ok">当前</span>' : '')
          + '</button>';
      }).join(''),
    );

    if (sel.otherOpts.length) {
      groups.push(
        '<div class="ms-menu-grp">其他岗位的 ATS 优化版</div>'
        + sel.otherOpts.map((o) => {
          const on = sel.optimizationId === o.optId;
          const meta = [
            o.targetLabel ? '原针对：' + o.targetLabel : '其他岗位优化版',
            o.scoreLabel,
            o.dateStr,
          ].filter(Boolean).join(' · ');
          return '<button type="button" role="option" class="ms-menu-item is-ats-other' + (on ? ' on' : '') + '"'
            + ' data-ms-pick="resume-opt" data-ms-value="' + esc(o.optId) + '" data-ms-resume-id="' + esc(o.resumeId) + '"'
            + ' aria-selected="' + (on ? 'true' : 'false') + '">'
            + '<span class="ms-mi-ic is-ats-other">' + ICON.spark + '</span>'
            + '<span class="ms-resume-main">'
            + '<span class="ms-resume-title-row"><b>' + esc(o.baseName) + '</b><span class="ms-ver-tag is-ats-other">其他岗位 ATS</span></span>'
            + '<small>' + esc(meta) + '</small>'
            + '</span>'
            + (on ? '<span class="ms-tag-ok">当前</span>' : '')
            + '</button>';
        }).join(''),
      );
    }

    menuHTML = '<div class="ms-menu" role="listbox" aria-label="选择面试使用的简历版本">' + groups.join('') + '</div>';
  }

  let bannerHTML = '';
  if (isAtsJob && sel.opt) {
    bannerHTML = '<div class="ms-ats-banner is-ats" data-mock-resume-banner="ats-job">'
      + '<div class="ms-ats-btxt"><b>已默认使用本岗位 ATS 优化版简历</b>'
      + '<span>面试官将直接基于改写后的经历与量化指标深挖追问</span></div>'
      + '<button type="button" class="ms-ats-bact ghost" data-mock-view-ats-opt="' + esc(sel.opt.optId) + '">查看优化对比</button>'
      + '</div>';
  } else if (isAtsOther) {
    bannerHTML = '<div class="ms-ats-banner is-other" data-mock-resume-banner="ats-other">'
      + '<div class="ms-ats-btxt"><b>当前使用的是其他岗位的 ATS 优化版</b>'
      + '<span>如需按「' + esc(jobTitle) + '」JD 精准匹配后再模拟，可先做一次本岗位 ATS 优化</span></div>'
      + '<button type="button" class="ms-ats-bact" data-mock-go-ats>为本岗位做 ATS →</button>'
      + '</div>';
  } else if (bestJobOpt) {
    bannerHTML = '<div class="ms-ats-banner is-switch" data-mock-resume-banner="has-job-ats">'
      + '<div class="ms-ats-btxt"><b>当前为原始简历 · 本岗位已有 ATS 优化版' + (bestJobOpt.scoreLabel ? '（' + esc(bestJobOpt.scoreLabel) + '）' : '') + '</b>'
      + '<span>建议切回优化版模拟，让面试追问与你准备投递的版本一致</span></div>'
      + '<button type="button" class="ms-ats-bact primary" data-mock-use-job-ats="' + esc(bestJobOpt.optId) + '">切回 ATS 优化版</button>'
      + '</div>';
  } else {
    bannerHTML = '<div class="ms-ats-banner is-nudge" data-mock-resume-banner="suggest-ats">'
      + '<div class="ms-ats-btxt"><b>当前使用的是原始简历，要不要先做 ATS 优化？</b>'
      + '<span>先针对「' + esc(jobTitle) + '」做 ATS 诊断与优化，面试官将直接按优化版追问（诊断 0 积分）；也可直接开面</span></div>'
      + '<button type="button" class="ms-ats-bact primary" data-mock-go-ats>去 ATS 优化 →</button>'
      + '</div>';
  }

  return '<div class="ms-resume"' + (open ? ' data-open="1"' : '') + '>'
    + '<button type="button" class="ms-resume-btn ' + btnCls + '" data-ms-menu="resume" aria-haspopup="listbox" aria-expanded="' + (open ? 'true' : 'false') + '">'
    + '<span class="ms-resume-badge-ic ' + btnCls + '">' + badgeIcon + '</span>'
    + '<span class="ms-resume-main">'
    + '<span class="ms-resume-title-row"><b>' + esc(sel.name) + '</b>' + versionPill + '</span>'
    + '<small>' + esc(subMeta) + '</small>'
    + '</span>'
    + '<span class="ms-resume-switch">切换</span>'
    + '<span class="ms-chev">' + ICON.chev + '</span>'
    + '</button>'
    + menuHTML
    + '</div>'
    + bannerHTML;
}

function segTabsHTML() {
  const tabs = [['favorites', '收藏岗位', ms.favorites.length], ['company', '公司选项', ms.companies.length]];
  return '<div class="ms-tabs" role="tablist">' + tabs.map(([key, label, count]) => (
    '<button type="button" role="tab" aria-selected="' + (ms.tab === key ? 'true' : 'false') + '"'
    + ' class="ms-tab' + (ms.tab === key ? ' on' : '') + '" data-mock-tab="' + key + '">'
    + '<span class="ms-ic">' + (key === 'favorites' ? ICON.star : ICON.folder) + '</span>' + label + '（' + count + '）</button>'
  )).join('') + '</div>';
}

function selectField({ id, icon, value, options, label }) {
  return selectHTML({ id, icon, value, options, label, placeholder: '暂无可选项' });
}

function dnaHintHTML() {
  if (!ms.selectedJob) return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>选择公司与岗位后，自动加载企业面试基因与高频考察维度</p>';
  const company = ms.selectedJob.company || ms.dnaCompany;
  if (ms.dnaLoading) return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>正在读取「' + esc(company) + '」企业面试基因…</p>';
  const d = ms.dna;
  if (!d || d.available === false) {
    return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(company || '目标企业') + ' 暂无精调面试基因 · 开场时将按该岗位 JD 与公司业务场景定制出题</p>';
  }
  const lead = (d.focusAreas && d.focusAreas[0] && d.focusAreas[0].dimension) ? d.focusAreas[0].dimension : '';
  const text = [lead, d.tagline].filter(Boolean).join(' · ') || '已加载企业面试基因，开场时按公司风格出题';
  return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(text) + '</p>';
}

function deviceHTML() {
  const ready = ms.micState === 'ready';
  const micTitle = ready
    ? (ms.micHeardSpeech ? '麦克风收音正常 · 已检测到清晰人声 ✓' : '麦克风已连接 · 请说句话测试收音')
    : ms.micState === 'blocked' ? '麦克风受阻' : ms.micState === 'checking' ? '正在检测麦克风…' : '麦克风待检测';
  const micSub = ready
    ? (ms.micHeardSpeech
        ? ((ms.micDeviceLabel ? '当前设备：' + ms.micDeviceLabel + ' · ' : '') + '音量反馈正常')
        : '对着麦克风说话观察音量条；若不动请在下方切换麦克风设备')
    : '点击检测麦克风并选择收音设备（进入语音面试必检）';
  const micBadge = ready
    ? '<span class="ms-dev-badge is-ok">已就绪</span>'
    : '<span class="ms-dev-badge is-req">必选</span>';
  const camTitle = ms.camOn
    ? ('摄像头已就绪' + (ms.camLabel ? '（' + ms.camLabel + '）' : ''))
    : ms.camError ? '摄像头未开启（已跳过）' : '摄像头未开启';
  const camSub = ms.camOn
    ? '点击可关闭本地画面'
    : '非强制 · 不开或打不开摄像头也能正常开始面试';
  const camBadge = ms.camOn
    ? '<span class="ms-dev-badge is-ok">已开启</span>'
    : '<span class="ms-dev-badge is-opt">可选</span>';
  const micPicker = (ready && ms.micDevices.length > 0)
    ? '<div class="ms-field-group ms-mic-pick"><label class="ms-flbl">收音麦克风设备</label>'
      + selectField({
        id: 'msMicSel',
        icon: ICON.mic,
        value: ms.micDeviceId || (ms.micDevices[0] && ms.micDevices[0].deviceId) || '',
        label: '收音麦克风设备',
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
    + '<p class="ms-device-note">仅麦克风为必选项，摄像头可不开启 · 建议佩戴耳机以获得更稳定的收音效果</p>';
}

function resumableBannerHTML() {
  const snap = typeof hooks.getResumableInterview === 'function' ? hooks.getResumableInterview() : null;
  if (!snap || !snap.sessionId) return '';
  const co = String((snap.j && (snap.j.company || snap.j.c)) || '').trim();
  const title = String((snap.j && snap.j.title) || '模拟面试').trim();
  const label = [co, title].filter(Boolean).join(' · ');
  return '<div class="ms-resume-bar" data-mock-resumable>'
    + '<div class="ms-resume-main"><b>未结束的模拟面试 · 会话 #' + esc(String(snap.sessionId)) + '</b>'
    + '<span>' + esc(label) + ' · 第 ' + esc(String(snap.currentRound || 1)) + '/' + esc(String(snap.totalRounds || 1)) + ' 轮</span></div>'
    + '<div class="ms-resume-acts">'
    + '<button type="button" class="btn-lime ms-resume-go" data-mock-resume-session>回到面试间继续</button>'
    + '<button type="button" class="btn-ghost ms-resume-end" data-mock-finish-session>直接结束并出报告</button>'
    + '<button type="button" class="ms-rep-btn" data-mock-discard-session>忽略</button>'
    + '</div></div>';
}

function historyHTML() {
  const resumeBar = resumableBannerHTML();
  if (isGuestSession() || (!ms.history.length && !resumeBar)) return { hidden: true, html: '' };
  const rows = ms.history.slice(0, 8).map((item) => {
    const dt = item.created_at ? String(item.created_at).slice(0, 10) : '';
    const hasReport = item.has_report !== false && (Boolean(item.report_grade) || typeof item.overall_score === 'number' || item.has_report === true);
    const score = typeof item.overall_score === 'number' ? item.overall_score + ' 分' : (hasReport ? '已评估' : '待生成报告');
    const gradePart = hasReport ? (' · ' + esc(item.report_grade || 'B')) : '';
    const titleSuffix = item.job_title ? (' · ' + item.job_title) : '';
    return '<div class="ms-rep-row"><div class="ms-rep-main"><b>' + esc((item.target_company || '模拟面试') + titleSuffix) + '</b>'
      + '<span>' + esc(item.mode === 'gauntlet' ? '多轮 Gauntlet' : '单轮专项') + gradePart + ' · ' + esc(score) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<div class="ms-rep-acts">'
      + (Number(item.job_id) > 0 ? '<button type="button" class="ms-rep-btn jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">岗位信息</button>' : '')
      + '<button type="button" class="ms-rep-btn" data-mock-history-id="' + esc(String(item.id)) + '">' + (hasReport ? '查看报告' : '生成报告') + '</button></div></div>';
  }).join('');
  const histSection = ms.history.length ? ('<div class="ms-rep-head">最近面试报告</div>' + rows) : '';
  return { hidden: false, html: resumeBar + histSection };
}

function creditsText() {
  const c = window.LXR && window.LXR.credits;
  const payload = c && c.data ? c.data : c;
  const balance = payload && payload.balance != null ? Number(payload.balance) : NaN;
  if (!Number.isFinite(balance)) return '剩余积分 —';
  const prices = Array.isArray(payload && payload.prices) ? payload.prices : [];
  const ivRule = prices.find((p) => p && p.metric === 'interview_minute');
  const rate = ivRule && Number(ivRule.creditCost) > 0 ? Math.round(Number(ivRule.creditCost)) : 10;
  const displayBal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(
    Math.abs(balance - Math.round(balance)) < 1e-6 ? Math.round(balance) : Math.round(balance * 100) / 100,
  );
  return '剩余积分 <b>' + displayBal + '</b> · ' + rate + ' 分/分钟';
}

function paintTopPills() {
  const queue = $('#mockQueuePill');
  if (queue) {
    const running = Array.isArray(state.que && state.que.mock) && state.que.mock.some((x) => x && x.s === 'run');
    queue.innerHTML = '<i></i>' + (running ? '面试进行中' : '队列空闲 · 随时开始');
    queue.classList.toggle('busy', running);
  }
  const device = $('#mockDevicePill');
  if (device) {
    const ok = ms.micState === 'ready';
    device.innerHTML = '<i></i>' + (ok ? '设备自检：良好' : ms.micState === 'blocked' ? '设备自检：受阻' : '设备自检：待检测');
    device.classList.toggle('ok', ok);
  }
  const credit = $('#mockCreditPill');
  if (credit) credit.innerHTML = creditsText();
}

// 积分由 bridge 异步加载，到了再补一次「剩余积分」胶囊，避免首帧显示占位符。
window.addEventListener('lxr:credits', () => {
  if ($('#mockCreditPill')) paintTopPills();
});
window.addEventListener('lxr:mock-resumable', () => {
  renderMockSetup();
});

/* ---------------------------------------------------------------- 整页渲染 */

function targetJobCardHTML() {
  const j = ms.selectedJob;
  if (!j) {
    return '<div class="ms-target-empty">'
      + '<div><b>尚未选定目标岗位</b><p>请返回队列选择一个岗位，或从公司库挑选目标公司与岗位。</p></div>'
      + '<div class="ms-target-acts">'
      + '<button type="button" class="btn-ghost" data-mock-back-list>返回列表</button>'
      + '<button type="button" class="btn-lime" data-mock-custom>从公司库选岗</button>'
      + '</div></div>';
  }
  const company = String(j.company || j.c || ms.selectedCompany || '').trim();
  const title = String(j.title || '目标岗位').trim();
  const city = String(j.city || j.region || '').trim();
  const srcLabel = ms.entrySource === 'company' ? '来自公司库' : '来自收藏 / 队列';
  const swapLabel = ms.entrySource === 'company' ? '换个公司/岗位' : '返回换岗';
  return '<div class="ms-target-card">'
    + '<div class="ms-target-main">'
    + companyAvatarHTML(company || title, 'ms-target-tile', j)
    + '<div class="ms-target-info">'
    + '<div class="ms-target-top"><h2>' + esc(title) + '</h2><span class="ms-src-tag">' + esc(srcLabel) + '</span></div>'
    + '<div class="ms-target-meta">' + esc([company, city].filter(Boolean).join(' · ') || '目标岗位') + '</div>'
    + dnaHintHTML()
    + '</div></div>'
    + '<div class="ms-target-acts">'
    + (Number(j.id) > 0 ? '<button type="button" class="btn-ghost ms-target-swap jinfo-btn" data-job-info="' + esc(String(j.id)) + '">岗位信息</button>' : '')
    + '<button type="button" class="btn-ghost ms-target-swap" data-mock-change-job>' + esc(swapLabel) + '</button>'
    + '</div>'
    + '</div>';
}

function roundsFieldHTML() {
  if (ms.mode === 'gauntlet') {
    return selectField({
      id: 'msRoundsSel', icon: ICON.timer, value: String(ms.totalRounds), label: '面试轮次',
      options: [2, 3, 4].map((n) => ({ value: String(n), text: n + ' 轮经典面试' })),
    });
  }
  return '<div class="ms-static-field" aria-label="面试轮次">'
    + '<span class="ms-ic">' + ICON.timer + '</span>'
    + '<div><b>1 轮专项面试</b><small>切换为多轮闯关可调整轮次</small></div></div>';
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
  const startReason = !hasConfirmed ? '请先在简历页确认简历分层'
    : !ms.selectedJob ? '请先选择一个目标岗位'
      : isHydratingJob ? '正在同步岗位信息…'
        : ms.micState !== 'ready' ? '请先完成右侧麦克风检测（或使用免麦纯文字练习）' : '';

  const selResume = activeResumeSelection();
  const resumeIndHTML = !hasConfirmed ? ''
    : selResume.kind === 'ats_job'
      ? '<span class="ms-ver-ind is-ats"><i></i>当前：本岗位 ATS 优化版</span>'
      : selResume.kind === 'ats_other'
        ? '<span class="ms-ver-ind is-ats-other"><i></i>当前：其他岗位 ATS 优化版</span>'
        : '<span class="ms-ver-ind is-orig"><i></i>当前：原始简历</span>';

  root.innerHTML = '<section class="card ms-stage ms-stage-v2">'
    + resumableBannerHTML()
    + targetJobCardHTML()
    + '<div class="ms-grid2">'
    + '<section class="ms-pane">'
    + '<div class="ms-pane-h"><span class="ms-num">1</span><h3>简历与面试设置</h3></div>'
    + '<div class="ms-field-group"><div class="ms-flbl-row"><label class="ms-flbl">面试使用简历</label>' + resumeIndHTML + '</div>' + resumeFieldHTML() + '</div>'
    + '<div class="ms-opts">'
    + '<div class="ms-field-group"><label class="ms-flbl">面试模式</label>' + selectField({
      id: 'msModeSel', icon: ICON.trophy, value: ms.mode, label: '面试模式',
      options: [
        { value: 'single', text: '单轮专项面试', desc: '单场聚焦一个考察方向' },
        { value: 'gauntlet', text: 'Gauntlet 多轮闯关', desc: '连续多轮追问，贴近真实终面' },
      ],
    }) + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">面试轮次</label>' + roundsFieldHTML() + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">面试语言</label>' + selectField({
      id: 'msLangSel', icon: ICON.globe, value: ms.language, label: '面试语言',
      options: [{ value: 'zh', text: '中文（普通话）' }, { value: 'en', text: 'English（英文）' }],
    }) + '</div>'
    + '<div class="ms-field-group"><label class="ms-flbl">考察重点</label>' + selectField({
      id: 'msTypeSel', icon: ICON.compass, value: ms.interviewType, label: '考察重点',
      options: [
        { value: 'mixed', text: '综合能力考查', desc: '技术、行为与动机按比例混合' },
        { value: 'technical', text: '技术深挖', desc: '围绕 JD 与项目细节追问' },
        { value: 'behavioral', text: '行为面（BQ）', desc: '按 STAR 结构追问经历' },
        { value: 'case', text: '案例面试（Case）', desc: '围绕真实业务痛点拆解框架与估算' },
        { value: 'hr', text: 'HR 终面', desc: '动机、稳定性与期望' },
      ],
    }) + '</div>'
    + '</div>'
    + '</section>'
    + '<section class="ms-pane">'
    + '<div class="ms-pane-h"><span class="ms-num">2</span><h3>设备自检</h3></div>'
    + deviceHTML()
    + '</section>'
    + '</div>'
    + '<footer class="ms-footer">'
    + '<div class="ms-footer-note"><span>预计 12–15 分钟 · 结束后 1 分钟内生成多维度分析报告</span>'
    + (startReason ? '<span class="ms-cta-reason">' + esc(startReason) + '</span>' : '') + '</div>'
    + '<div class="ms-footer-acts">'
    + (ms.micState !== 'ready'
      ? '<button type="button" class="btn-ghost ms-start-text" data-mock-start-text'
        + (canStartBase ? '' : ' disabled') + '>免麦纯文字练习</button>'
      : '')
    + '<button type="button" class="btn-lime ms-start-v2" data-mock-start-configured'
    + (canStart ? '' : ' disabled') + '><span class="ms-start-ic">' + ICON.spark + '</span>'
    + (ms.camOn ? '开始全真视听面试' : '开始全真语音面试') + '</button>'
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
      toast('已切换为本岗位 ATS 优化版简历');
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
        resumeVersionTag: selT.kind === 'ats_job' ? 'ATS 优化版' : selT.kind === 'ats_other' ? 'ATS 优化版（其他岗位）' : '原始简历',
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
        resumeVersionTag: selC.kind === 'ats_job' ? 'ATS 优化版' : selC.kind === 'ats_other' ? 'ATS 优化版（其他岗位）' : '原始简历',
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
    else if (id === 'msLangSel') ms.language = e.target.value === 'en' ? 'en' : 'zh';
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
