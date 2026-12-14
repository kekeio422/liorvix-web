// Pre-interview setup workstation: confirmed resume, favorites/company job picker,
// Company DNA preview, mode/rounds/language settings, mandatory mic+VAD preflight,
// optional local-only camera PiP, and server interview history list.
import { hooks, confirmedResumeId, isGuestSession } from './state.js';
import { $, esc } from './ui.js';

const ms = {
  loaded: false, loading: false, tab: 'favorites', favorites: [], companies: [],
  selectedCompany: '', companyJobs: [], loadingCompanyJobs: false, selectedJob: null,
  resumeId: '', mode: 'single', totalRounds: 1, language: 'zh', interviewType: 'mixed',
  dna: null, dnaLoading: false, dnaCompany: '', micState: 'idle', micError: '',
  vadReady: false, micLevel: 0, camOn: false, camError: '', history: [], historyLoaded: false,
};

let testMicStream = null, testAudioCtx = null, testRaf = 0, testCamStream = null;

export function stopPreflightMedia() {
  if (testRaf) { cancelAnimationFrame(testRaf); testRaf = 0; }
  if (testMicStream) { testMicStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testMicStream = null; }
  if (testAudioCtx) { try { testAudioCtx.close(); } catch (e) {} testAudioCtx = null; }
  if (testCamStream) { testCamStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); testCamStream = null; }
  ms.micLevel = 0; ms.camOn = false;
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
        const fill = $('#mockMicMeterFill'); if (fill) fill.style.width = Math.max(4, ms.micLevel) + '%';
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
    ms.camOn = false; ms.camError = ''; renderMockSetup(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ms.camError = '当前浏览器不支持本地摄像头预览'; renderMockSetup(); return;
  }
  try {
    testCamStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' } });
    ms.camOn = true; ms.camError = ''; renderMockSetup();
    const video = $('#mockSetupCam');
    if (video) { video.srcObject = testCamStream; video.play().catch(() => {}); }
  } catch {
    ms.camOn = false; ms.camError = '摄像头未授权或不可用（可仅开启麦克风完成全真语音面试）'; renderMockSetup();
  }
}

function dnaPreviewHTML() {
  if (!ms.selectedJob) return '<div class="ms-dna muted">选择公司与岗位后，自动加载企业面试基因与高频考察维度</div>';
  if (ms.dnaLoading) return '<div class="ms-dna muted">正在读取「' + esc(ms.selectedJob.company || ms.dnaCompany) + '」企业面试基因…</div>';
  const d = ms.dna;
  if (!d || d.available === false) {
    return '<div class="ms-dna"><b>' + esc(ms.selectedJob.company || '目标企业') + ' · 面试基因将在开场时自动生成</b>'
      + '<p>' + esc((d && d.message) || '开始面试后，系统会结合公司风格与岗位 JD 自动生成评估标尺。') + '</p></div>';
  }
  const areas = (d.focusAreas || []).map((f) => '<span class="ms-tag">' + esc(f.dimension) + ' ' + Math.round((f.weight || 0) * 100) + '%</span>').join('');
  const qs = (d.signatureQuestions || []).slice(0, 2).map((q) => '<li>' + esc(q) + '</li>').join('');
  return '<div class="ms-dna"><div class="ms-dna-top"><b>' + esc(d.company || ms.selectedJob.company) + '</b><span class="ms-badge">' + esc(d.source || 'dna') + (d.version ? ' v' + d.version : '') + '</span></div>'
    + (d.tagline ? '<p class="ms-dna-tag">' + esc(d.tagline) + '</p>' : '')
    + (areas ? '<div class="ms-tags">' + areas + '</div>' : '') + (qs ? '<ul class="ms-qs">' + qs + '</ul>' : '') + '</div>';
}

function historyHTML() {
  if (isGuestSession()) return '';
  if (!ms.history.length) return '<div class="ms-hist-empty">暂无服务端面试记录：完成一次全真模拟面试后，可随时在这里回看六维雷达图与逐题复盘。</div>';
  return '<div class="ms-hist-list">' + ms.history.slice(0, 8).map((item) => {
    const dt = item.created_at ? String(item.created_at).slice(0, 10) : '';
    const score = typeof item.overall_score === 'number' ? item.overall_score + ' 分' : '已评估';
    return '<div class="ms-hist-row"><div class="ms-hist-main"><b>' + esc(item.target_company || '模拟面试') + '</b>'
      + '<span>' + esc(item.mode === 'gauntlet' ? '多轮 Gauntlet' : '单轮专项') + ' · ' + esc(item.report_grade || 'B') + ' · ' + esc(score) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<button type="button" class="btn-ghost" data-mock-history-id="' + esc(String(item.id)) + '">查看报告</button></div>';
  }).join('') + '</div>';
}

export function renderMockSetup() {
  const root = $('#mockSetup');
  if (!root) return;
  syncMockSetupState();
  const confirmed = getConfirmedResumes(), hasConfirmed = confirmed.length > 0;
  const curJobId = ms.selectedJob ? String(ms.selectedJob.id) : '';
  const jobList = ms.tab === 'favorites' ? ms.favorites : ms.companyJobs;
  const canStart = Boolean(hasConfirmed && ms.resumeId && ms.selectedJob && ms.micState === 'ready');
  const startReason = !hasConfirmed ? '请先在简历页确认简历分层' : !ms.selectedJob ? '请选择一个目标岗位' : ms.micState !== 'ready' ? '请先通过上方麦克风检测' : '';

  root.innerHTML = '<div class="card ms-card">'
    + '<div class="ms-head"><div><h2>全真视听 AI Mock 面试台</h2><p>WS 双工实时语音识别（Silero v5 VAD 门控）+ Cartesia 连续播报（支持随时打断）+ 可选本地摄像头画中画</p></div>'
    + '<span class="ms-pill ' + (ms.micState === 'ready' ? 'ok' : ms.micState === 'blocked' ? 'err' : '') + '">'
    + (ms.micState === 'ready' ? '设备就绪' : ms.micState === 'blocked' ? '麦克风受阻' : '待设备预检') + '</span></div>'
    + '<div class="ms-grid"><div class="ms-col"><label class="ms-lbl">1. 已确认简历（分层标尺数据源）</label>'
    + (hasConfirmed
      ? '<select class="ms-sel" id="msResumeSel">' + confirmed.map((r) => { const rid = resumeNumericId(r); return '<option value="' + esc(rid) + '"' + (rid === String(ms.resumeId) ? ' selected' : '') + '>' + esc(r.name || r.file_name || ('简历 #' + rid)) + '</option>'; }).join('') + '</select>'
      : '<div class="ms-warn"><span>还没有已确认分层的简历</span><button type="button" class="btn-lime" data-go="resume">去简历页确认</button></div>')
    + '<div class="ms-tabs"><button type="button" class="ms-tab' + (ms.tab === 'favorites' ? ' on' : '') + '" data-mock-tab="favorites">收藏岗位（' + ms.favorites.length + '）</button>'
    + '<button type="button" class="ms-tab' + (ms.tab === 'company' ? ' on' : '') + '" data-mock-tab="company">按公司选岗（' + ms.companies.length + '）</button></div>'
    + (ms.tab === 'company' ? '<select class="ms-sel" id="msCompanySel">' + (ms.companies.length ? ms.companies.map((c) => '<option value="' + esc(c) + '"' + (c === ms.selectedCompany ? ' selected' : '') + '>' + esc(c) + '</option>').join('') : '<option value="">暂无公司目录</option>') + '</select>' : '')
    + '<select class="ms-sel" id="msJobSel">' + (ms.loadingCompanyJobs ? '<option value="">正在加载岗位…</option>' : jobList.length ? jobList.map((j) => '<option value="' + esc(String(j.id)) + '"' + (String(j.id) === curJobId ? ' selected' : '') + '>' + esc((j.company ? j.company + ' · ' : '') + j.title) + '</option>').join('') : '<option value="">暂无可选岗位，请切换Tab或先收藏岗位</option>') + '</select>'
    + dnaPreviewHTML() + '</div>'
    + '<div class="ms-col"><label class="ms-lbl">2. 面试模式与设备预检</label><div class="ms-cfg">'
    + '<select class="ms-sel" id="msModeSel"><option value="single"' + (ms.mode === 'single' ? ' selected' : '') + '>Single 单轮专项</option><option value="gauntlet"' + (ms.mode === 'gauntlet' ? ' selected' : '') + '>Gauntlet 多轮闯关</option></select>'
    + (ms.mode === 'gauntlet' ? '<select class="ms-sel" id="msRoundsSel">' + [2, 3, 4].map((n) => '<option value="' + n + '"' + (Number(ms.totalRounds) === n ? ' selected' : '') + '>' + n + ' 轮连续面试</option>').join('') + '</select>' : '')
    + '<select class="ms-sel" id="msLangSel"><option value="zh"' + (ms.language === 'zh' ? ' selected' : '') + '>中文面试 (zh)</option><option value="en"' + (ms.language === 'en' ? ' selected' : '') + '>English (en)</option></select>'
    + '<select class="ms-sel" id="msTypeSel"><option value="mixed"' + (ms.interviewType === 'mixed' ? ' selected' : '') + '>综合考察</option><option value="technical"' + (ms.interviewType === 'technical' ? ' selected' : '') + '>技术深挖</option><option value="behavioral"' + (ms.interviewType === 'behavioral' ? ' selected' : '') + '>行为面 (BQ)</option><option value="hr"' + (ms.interviewType === 'hr' ? ' selected' : '') + '>HR 终面</option></select></div>'
    + '<div class="ms-preflight"><div class="ms-pf-row"><button type="button" class="btn-ghost" data-mock-mic-test>' + (ms.micState === 'ready' ? '重新检测麦克风' : ms.micState === 'checking' ? '检测中…' : '检测麦克风 & VAD') + '</button>'
    + '<button type="button" class="btn-ghost" data-mock-cam-toggle>' + (ms.camOn ? '关闭本地摄像头' : '开启本地摄像头 (可选)') + '</button></div>'
    + '<div class="ms-meter"><i id="mockMicMeterFill" style="width:' + Math.max(4, ms.micLevel) + '%"></i></div>'
    + '<div class="ms-pf-note">' + (ms.micState === 'ready' ? '麦克风正常 · Silero VAD ' + (ms.vadReady ? '就绪' : '将使用浏览器音频门控') : '进入全真语音面试前必须完成麦克风授权与检测') + '</div>'
    + (ms.micError ? '<div class="ms-err" data-mock-mic-error>' + esc(ms.micError) + '</div>' : '')
    + (ms.camError ? '<div class="ms-err">' + esc(ms.camError) + '</div>' : '')
    + (ms.camOn ? '<div class="ms-cam-wrap"><video id="mockSetupCam" autoplay muted playsinline></video><span>仅本地画中画预览，绝不上传视频画面</span></div>' : '')
    + '</div><div class="ms-start-row"><button type="button" class="btn-lime ms-start-btn" data-mock-start-configured' + (canStart ? '' : ' disabled') + '>开始全真语音面试</button>'
    + (startReason ? '<span class="ms-reason">' + esc(startReason) + '</span>' : '') + '</div></div></div></div>'
    + '<div class="card ms-hist-card"><div class="ms-hist-head"><h3>历史全真面试报告回看</h3></div>' + historyHTML() + '</div>';

  if (ms.camOn && testCamStream) {
    const v = $('#mockSetupCam');
    if (v && v.srcObject !== testCamStream) { v.srcObject = testCamStream; v.play().catch(() => {}); }
  }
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
  if (e.target.closest('[data-mock-mic-test]')) { runMicPreflight(); return true; }
  if (e.target.closest('[data-mock-cam-toggle]')) { toggleCamPreflight(); return true; }
  if (e.target.closest('[data-mock-start-configured]')) {
    if (!ms.resumeId || !ms.selectedJob || ms.micState !== 'ready') return true;
    const camEnabled = ms.camOn;
    stopPreflightMedia();
    if (typeof hooks.startConfiguredMock === 'function') {
      hooks.startConfiguredMock({
        resumeId: Number(ms.resumeId), job: ms.selectedJob, mode: ms.mode,
        totalRounds: ms.mode === 'gauntlet' ? Number(ms.totalRounds) : 1,
        language: ms.language, interviewType: ms.interviewType, camEnabled,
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
    if (id === 'msResumeSel') ms.resumeId = e.target.value;
    else if (id === 'msCompanySel') loadCompanyJobs(e.target.value);
    else if (id === 'msJobSel') {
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
}
