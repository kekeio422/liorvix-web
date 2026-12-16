// AI Mock 面试台（2026-12-14 重做）：确认简历/目标岗位、选择模式与语言、设备自检、开始面试，
// 以及「历史模拟记录」里的服务端面试报告。
// 布局对齐设计稿：页头三枚状态胶囊 + 三列配置卡 + 全宽开始按钮 + 记录卡。
import { hooks, confirmedResumeId, findJob, isGuestSession, state } from './state.js';
import { $, esc } from './ui.js';
import { selectHTML } from './select.js';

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
  loaded: false, loading: false, tab: 'favorites', favorites: [], companies: [],
  selectedCompany: '', companyJobs: [], loadingCompanyJobs: false, selectedJob: null,
  resumeId: '', mode: 'single', totalRounds: 3, language: 'zh', interviewType: 'mixed',
  dna: null, dnaLoading: false, dnaCompany: '', micState: 'idle', micError: '',
  vadReady: false, micLevel: 0, camOn: false, camLabel: '', camError: '',
  history: [], historyLoaded: false, menu: '',
};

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

export function syncMockSetupState() {
  const confirmed = getConfirmedResumes();
  const activeId = confirmedResumeId();
  if (!ms.resumeId || !confirmed.some((r) => resumeNumericId(r) === String(ms.resumeId))) {
    ms.resumeId = activeId ? String(activeId) : (confirmed[0] ? resumeNumericId(confirmed[0]) : '');
  }
}

export function refreshMockHistory() {
  if (isGuestSession() || !window.LXR || typeof window.LXR.dashboardInterviews !== 'function') return Promise.resolve([]);
  return window.LXR.dashboardInterviews().then((data) => {
    ms.history = (data && Array.isArray(data.interviews)) ? data.interviews : [];
    ms.historyLoaded = true;
    renderMockSetup();
    return ms.history;
  }).catch(() => { ms.historyLoaded = true; return []; });
}

function loadDnaPreview(company) {
  const name = String(company || '').trim();
  if (!name || name === ms.dnaCompany || !window.LXR || typeof window.LXR.companyDna !== 'function') return;
  ms.dnaCompany = name; ms.dnaLoading = true; ms.dna = null;
  renderMockSetup();
  window.LXR.companyDna(name).then((data) => {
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
 * 从岗位卡/队列点「立即开始」时，把该岗位预选到面试台，而不是弹老的 runner 卡片。
 * 设备自检仍然是硬门槛（麦克风没通过就不放行），所以这里只做预选 + 滚动定位。
 */
export function selectMockJob(k) {
  const key = String(k == null ? '' : k).trim();
  if (!key) return false;
  const j = findJob(key);
  if (!j) return false;
  const id = String(j.id || '');
  if (!id) return false;
  const company = j.c || j.company || '';
  ms.selectedJob = { id, title: j.title || '目标岗位', company, c: company, city: j.city || '' };
  // 让下拉里真的有这个岗位：收藏里没有就并进「公司选项」，否则下拉会显示别的岗位而实际开始的是这一个。
  const inFavorites = (ms.favorites || []).some((x) => String(x.id) === id);
  if (!inFavorites) {
    ms.tab = 'company';
    if (company) ms.selectedCompany = company;
    ms.companyJobs = [ms.selectedJob].concat((ms.companyJobs || []).filter((x) => String(x.id) !== id));
  }
  ensureMockSetupLoaded();
  renderMockSetup();
  if (company) loadDnaPreview(company);
  const root = $('#mockSetup');
  if (root && typeof root.scrollIntoView === 'function') {
    try { root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { root.scrollIntoView(); }
  }
  return true;
}

async function runMicPreflight() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ms.micState = 'blocked'; ms.micError = '当前浏览器不支持麦克风采集，请升级 Chrome / Edge。';
    renderMockSetup(); return;
  }
  ms.micState = 'checking'; ms.micError = ''; renderMockSetup();
  try {
    if (testMicStream) { testMicStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testMicStream = null; }
    testMicStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (Ctor) {
      if (testAudioCtx) { try { await testAudioCtx.close(); } catch (e) {} }
      testAudioCtx = new Ctor();
      if (testAudioCtx.state === 'suspended') await testAudioCtx.resume().catch(() => {});
      const src = testAudioCtx.createMediaStreamSource(testMicStream);
      const analyser = testAudioCtx.createAnalyser(); analyser.fftSize = 256; src.connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const sampleLoop = () => {
        if (!testMicStream || ms.micState !== 'ready') return;
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) { const d = Math.abs((buf[i] - 128) / 128); if (d > peak) peak = d; }
        ms.micLevel = Math.min(100, Math.round(peak * 220));
        const fill = $('#mockMicMeterFill'); if (fill) fill.style.width = Math.max(6, ms.micLevel) + '%';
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
    ms.camError = '当前浏览器不支持本地摄像头预览'; renderMockSetup(); return;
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
    ms.camOn = false; ms.camError = '摄像头未授权或不可用（可仅开启麦克风完成全真语音面试）'; renderMockSetup();
  }
}

/* ---------------------------------------------------------------- 渲染组件 */

function resumeOptions() {
  return getConfirmedResumes().map((r) => {
    const id = resumeNumericId(r);
    const name = r.name || r.file_name || ('简历 #' + id);
    const size = r.fileSize || r.file_size;
    const meta = size ? (Number(size) / (1024 * 1024)).toFixed(2) + ' MB' : '分层已确认';
    return { id, name, meta };
  });
}

function resumeFieldHTML() {
  const options = resumeOptions();
  if (!options.length) {
    return '<div class="ms-warn"><span>还没有已确认分层的简历</span>'
      + '<button type="button" class="ms-warn-btn" data-go="resume">去确认简历</button></div>';
  }
  const current = options.find((o) => o.id === String(ms.resumeId)) || options[0];
  const open = ms.menu === 'resume';
  return '<div class="ms-resume"' + (open ? ' data-open="1"' : '') + '>'
    + '<button type="button" class="ms-resume-btn" data-ms-menu="resume" aria-haspopup="listbox" aria-expanded="' + (open ? 'true' : 'false') + '">'
    + '<span class="ms-ic">' + ICON.file + '</span>'
    + '<span class="ms-resume-main"><b>' + esc(current.name) + '</b><small>' + esc(current.meta) + '</small></span>'
    + '<span class="ms-tag-ok">已解析</span><span class="ms-chev">' + ICON.chev + '</span>'
    + '</button>'
    + (open ? '<div class="ms-menu" role="listbox">' + options.map((o) => (
      '<button type="button" role="option" class="ms-menu-item' + (o.id === current.id ? ' on' : '') + '"'
      + ' data-ms-pick="resume" data-ms-value="' + esc(o.id) + '" aria-selected="' + (o.id === current.id ? 'true' : 'false') + '">'
      + '<span class="ms-ic">' + ICON.file + '</span><span class="ms-resume-main"><b>' + esc(o.name) + '</b><small>' + esc(o.meta) + '</small></span>'
      + (o.id === current.id ? '<span class="ms-tag-ok">当前</span>' : '') + '</button>'
    )).join('') + '</div>' : '')
    + '</div>';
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
    return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(company || '目标企业') + ' 暂无精调面试基因 · 开场时自动生成</p>';
  }
  const lead = (d.focusAreas && d.focusAreas[0] && d.focusAreas[0].dimension) ? d.focusAreas[0].dimension : '';
  const text = [lead, d.tagline].filter(Boolean).join(' · ') || '已加载企业面试基因，开场时按公司风格出题';
  return '<p class="ms-hint"><span class="ms-ic">' + ICON.bulb + '</span>' + esc(text) + '</p>';
}

function deviceHTML() {
  const ready = ms.micState === 'ready';
  const micTitle = ready ? '麦克风已连接 · 正常' : ms.micState === 'blocked' ? '麦克风受阻' : ms.micState === 'checking' ? '正在检测麦克风…' : '麦克风待检测';
  const micSub = ready ? '检测麦克风音频' : '点击开始检测麦克风';
  const camTitle = ms.camOn ? '摄像头已就绪' + (ms.camLabel ? '（' + ms.camLabel + '）' : '') : '摄像头未开启';
  const camSub = ms.camOn ? '点击可关闭本地摄像头' : '开启本地摄像头';
  return '<button type="button" class="ms-device camera' + (ms.camOn ? ' on' : '') + '" data-mock-cam-toggle aria-label="' + esc(camTitle) + '">'
    + '<span class="ms-preview"><video id="mockSetupCam" autoplay muted playsinline' + (ms.camOn ? '' : ' hidden') + '></video>'
    + (ms.camOn ? '' : '<span class="ms-avatar">' + ICON.cam + '</span>') + '<i class="ms-dot" aria-hidden="true"></i></span>'
    + '<span class="ms-dev-text"><b>' + esc(camTitle) + '</b><small>' + esc(camSub) + '</small></span></button>'
    + '<button type="button" class="ms-device mic' + (ready ? ' on' : '') + '" data-mock-mic-test aria-label="' + esc(micTitle) + '">'
    + '<span class="ms-wave"><span class="ms-wave-ic">' + ICON.micWave + '</span><i class="ms-wave-bar"><i id="mockMicMeterFill" style="width:'
    + Math.max(6, ms.micLevel) + '%"></i></i></span>'
    + '<span class="ms-dev-text"><b>' + esc(micTitle) + '</b><small>' + esc(micSub) + '</small></span></button>'
    + '<p class="ms-device-note">建议佩戴耳机 · 测试时长约 12–15 分钟</p>'
    + (ms.micError ? '<p class="ms-err" data-mock-mic-error>' + esc(ms.micError) + '</p>' : '')
    + (ms.camError ? '<p class="ms-err">' + esc(ms.camError) + '</p>' : '');
}

function historyHTML() {
  if (isGuestSession() || !ms.history.length) return { hidden: true, html: '' };
  const rows = ms.history.slice(0, 8).map((item) => {
    const dt = item.created_at ? String(item.created_at).slice(0, 10) : '';
    const score = typeof item.overall_score === 'number' ? item.overall_score + ' 分' : '已评估';
    return '<div class="ms-rep-row"><div class="ms-rep-main"><b>' + esc(item.target_company || '模拟面试') + '</b>'
      + '<span>' + esc(item.mode === 'gauntlet' ? '多轮 Gauntlet' : '单轮专项') + ' · ' + esc(item.report_grade || 'B') + ' · ' + esc(score) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<button type="button" class="ms-rep-btn" data-mock-history-id="' + esc(String(item.id)) + '">查看报告</button></div>';
  }).join('');
  return { hidden: false, html: '<div class="ms-rep-head">最近面试报告</div>' + rows };
}

function creditsText() {
  const c = window.LXR && window.LXR.credits;
  const balance = c ? Number((c.data && c.data.balance) != null ? c.data.balance : c.balance) : NaN;
  if (!Number.isFinite(balance)) return '剩余积分 —';
  return '剩余积分 <b>' + balance + '</b>';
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

/* ---------------------------------------------------------------- 整页渲染 */

export function renderMockSetup() {
  const root = $('#mockSetup');
  if (!root) return;
  syncMockSetupState();
  const confirmed = getConfirmedResumes(), hasConfirmed = confirmed.length > 0;
  const jobList = ms.tab === 'favorites' ? ms.favorites : ms.companyJobs;
  const canStart = Boolean(hasConfirmed && ms.resumeId && ms.selectedJob && ms.micState === 'ready');
  const startReason = !hasConfirmed ? '请先在简历页确认简历分层'
    : !ms.selectedJob ? '请选择一个目标岗位'
      : ms.micState !== 'ready' ? '请先完成右侧麦克风检测' : '';

  const jobOptions = ms.loadingCompanyJobs
    ? [{ value: '', text: '正在加载岗位…' }]
    : jobList.map((j) => ({ value: String(j.id), text: (j.company ? j.company + ' · ' : '') + j.title }));

  root.innerHTML = '<section class="card ms-stage">'
    + '<header class="ms-stage-head"><h2>全真视听 AI Mock 面试台</h2>'
    + '<div class="ms-rule"></div>'
    + '<h3>配置全真面试场次</h3>'
    + '<p>双工实时音频交互（Stereo vs VAD 门限）· 支持视频连续捕捉与打断</p></header>'
    + '<div class="ms-cols">'
    + '<section class="ms-step"><h4><span class="ms-num">1</span>确认简历与目标岗位</h4>'
    + resumeFieldHTML() + segTabsHTML()
    + (ms.tab === 'company' ? selectField({
      id: 'msCompanySel', icon: ICON.build, value: ms.selectedCompany, label: '选择公司',
      options: ms.companies.map((c) => ({ value: c, text: c })),
    }) : '')
    + selectField({
      id: 'msJobSel', icon: ICON.target, value: ms.selectedJob ? String(ms.selectedJob.id) : '', label: '选择目标岗位',
      options: jobOptions,
    })
    + dnaHintHTML() + '</section>'
    + '<section class="ms-step"><h4><span class="ms-num">2</span>选择面试模式与语言</h4>'
    + selectField({
      id: 'msModeSel', icon: ICON.trophy, value: ms.mode, label: '面试模式',
      options: [
        { value: 'gauntlet', text: 'Gauntlet 多轮闯关', desc: '连续多轮追问，更接近真实终面节奏' },
        { value: 'single', text: '单轮专项面试', desc: '单场只聚焦一个考察方向' },
      ],
    })
    + selectField({
      id: 'msRoundsSel', icon: ICON.timer, value: String(ms.totalRounds), label: '面试轮次',
      options: [2, 3, 4].map((n) => ({ value: String(n), text: n + ' 轮经典面试' })),
    })
    + selectField({
      id: 'msLangSel', icon: ICON.globe, value: ms.language, label: '面试语言',
      options: [{ value: 'zh', text: '中文（普通话）' }, { value: 'en', text: 'English（英文）' }],
    })
    + selectField({
      id: 'msTypeSel', icon: ICON.compass, value: ms.interviewType, label: '考察重点',
      options: [
        { value: 'mixed', text: '综合能力考查', desc: '技术、行为与动机按比例混合出题' },
        { value: 'technical', text: '技术深挖', desc: '围绕 JD 与项目细节连续追问' },
        { value: 'behavioral', text: '行为面（BQ）', desc: '按 STAR 结构追问真实经历' },
        { value: 'hr', text: 'HR 终面', desc: '动机、稳定性、期望与薪资' },
      ],
    })
    + '</section>'
    + '<section class="ms-step"><h4><span class="ms-num">3</span>设备自检与测试</h4>'
    + deviceHTML() + '</section>'
    + '</div>'
    + '<div class="ms-cta"><button type="button" class="ms-start" data-mock-start-configured'
    + (canStart ? '' : ' disabled') + '><span class="ms-start-ic">' + ICON.spark + '</span>开始全真视听面试</button>'
    + '<p class="ms-cta-note">预计 12–15 分钟 · 结束后 1 分钟内生成多维度分析报告'
    + (startReason ? '<span class="ms-cta-reason">' + esc(startReason) + '</span>' : '') + '</p></div>'
    + '</section>';

  const reports = historyHTML();
  const repRoot = $('#msReports');
  if (repRoot) {
    repRoot.hidden = reports.hidden;
    repRoot.innerHTML = reports.html;
    // 「历史模拟记录」卡里同时有岗位队列与面试报告：报告变了，队列那块的空态要跟着重算。
    if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
  }
  paintTopPills();
  // 首帧积分可能还没从 /api/credits 回来：补拉一次，回来后再画一次胶囊。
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
  renderMockSetup();
}

export function handleMockSetupClick(e) {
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
    if (pick.dataset.msPick === 'resume') ms.resumeId = pick.dataset.msValue;
    ms.menu = '';
    renderMockSetup();
    return true;
  }
  if (ms.menu && !e.target.closest('.ms-resume')) closeMenu();
  if (e.target.closest('[data-mock-mic-test]')) { runMicPreflight(); return true; }
  if (e.target.closest('[data-mock-cam-toggle]')) { toggleCamPreflight(); return true; }
  if (e.target.closest('[data-mock-start-configured]')) {
    if (!ms.resumeId || !ms.selectedJob || ms.micState !== 'ready') return true;
    const camEnabled = ms.camOn;
    const resumeName = (resumeOptions().find((o) => o.id === String(ms.resumeId)) || {}).name || '';
    // 企业面试基因是按「当前选中岗位所属公司」加载的：公司和岗位对不上时不要把别的公司维度带进面试间。
    const dnaCompany = String(ms.dnaCompany || '').trim();
    const jobCompany = String(ms.selectedJob.company || ms.selectedCompany || '').trim();
    const focusAreas = (ms.dna && dnaCompany && dnaCompany === jobCompany && Array.isArray(ms.dna.focusAreas))
      ? ms.dna.focusAreas.map((f) => (f && f.dimension ? String(f.dimension) : '')).filter(Boolean)
      : [];
    stopPreflightMedia();
    if (typeof hooks.startConfiguredMock === 'function') {
      hooks.startConfiguredMock({
        resumeId: Number(ms.resumeId), job: ms.selectedJob, mode: ms.mode,
        totalRounds: ms.mode === 'gauntlet' ? Number(ms.totalRounds) : 1,
        language: ms.language, interviewType: ms.interviewType, camEnabled,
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
    renderMockSetup();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ms.menu) { closeMenu(); e.stopPropagation(); }
  });
}
