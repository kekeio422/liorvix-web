// Resume file upload flow (server async parse with local fallback) and resume list sync.
import { state, hooks, K_RES, K_RES_CUR, lsSet, applyCredits, applyBridgeResumes } from './state.js';
import { $, $$, esc, toast } from './ui.js';
import { readResume, nameFromFile } from './resume-parser.js';
import { renderRes, setResFilter } from './resume.js';
import { openSegPanel } from './resume-seg.js';

let meBusy = false;

function fileExt(name) {
  const s = String(name || '');
  return /\.docx$/i.test(s) ? 'DOCX' : (/\.doc$/i.test(s) ? 'DOC' : (/\.txt$/i.test(s) ? 'TXT' : 'PDF'));
}

export function upShowDone(name, ext, took, count, weak) {
  $('#upExt').textContent = ext;
  $('#upName').textContent = name;
  $('#upSum').textContent = count ? ('识别出 ' + count + ' 个字段') : '没读到文字';
  $('#upTime').textContent = weak ? '仅识别到文件名' : (took ? ('用时 ' + took + 's') : '已存入资料');
  $('#upDone').hidden = false;
}

const STATUS_STAGE_TEXT = {
  uploaded: '已上传，排队解析中…',
  parsing: '正在提取简历正文…',
  extracting_profile: '正在抽取教育、经历与技能结构…',
  deriving_segmentation: '正在推导求职分层与地区策略…',
  needs_confirmation: '解析完成，请核对并确认求职画像',
  ready: '解析完成',
};

function setResumeUploadStatus(name, msg, isError) {
  const box = $('#resUploadStatus');
  if (!box) return;
  if (!msg) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  box.classList.toggle('is-err', Boolean(isError));
  box.innerHTML = '<strong>' + esc(name || '简历处理') + '</strong><span>' + esc(msg) + '</span>';
}

function reloadResumeList(openConfirmId) {
  if (!window.LXR || !window.LXR.resumes) return;
  window.LXR.resumes().then(() => {
    applyBridgeResumes();
    lsSet(K_RES, state.resData); lsSet(K_RES_CUR, state.resCur);
    setResFilter('');
    renderRes();
    if (openConfirmId) openSegPanel(openConfirmId);
  }).catch(() => {});
}

function upRunLocal(name, file) {
  if (meBusy) return;
  meBusy = true;
  const ext = fileExt(name);
  $('#upAct').hidden = true;
  $('#upDone').hidden = true;
  $('#upSteps').hidden = false;
  const steps = $$('#upSteps .stp');
  steps.forEach((s) => { s.className = 'stp'; });
  const t0 = Date.now();
  let i = 0, animDone = false, parsed = null;

  function apply() {
    const r = parsed || {};
    hooks.saveParsedProfile(name, r, '刚刚从简历更新');
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    upShowDone(name, ext, ((Date.now() - t0) / 1000).toFixed(1), r.count || 0, r.weak);
    hooks.paintMe();
    hooks.applyResumeFilters(hooks.meData());
    if (r.weak) toast('这份文件读不出文字，只认出文件名，其余字段可以手动补');
    meBusy = false;
  }
  function tick() {
    if (i > 0) steps[i - 1].className = 'stp done';
    if (i >= steps.length) { animDone = true; if (parsed) apply(); return; }
    steps[i].className = 'stp on';
    i++;
    setTimeout(tick, 320 + Math.round(Math.random() * 120));
  }
  tick();

  readResume(file).then((r) => { parsed = r; if (animDone) apply(); })
    .catch(() => { parsed = { name: nameFromFile(name), count: 0, weak: true, roles: [], stack: [] }; if (animDone) apply(); });
}

function upRunServer(name, file) {
  meBusy = true;
  const ext = fileExt(name);
  $('#upAct').hidden = true;
  $('#upDone').hidden = true;
  $('#upSteps').hidden = false;
  const steps = $$('#upSteps .stp');
  steps.forEach((s) => { s.className = 'stp'; });
  const t0 = Date.now();
  const stepOn = (i) => {
    steps.forEach((s, idx) => { if (idx < i) s.className = 'stp done'; });
    if (steps[i]) steps[i].className = 'stp on';
  };
  stepOn(0);
  setResumeUploadStatus(name, '正在上传简历文件…', false);
  window.LXR.uploadResume(file).then((resume) => {
    stepOn(1);
    setResumeUploadStatus(name, STATUS_STAGE_TEXT.parsing, false);
    if (window.LXR.resumes) window.LXR.resumes().catch(() => {});
    return window.LXR.waitForResume(resume.id, (status) => {
      setResumeUploadStatus(name, STATUS_STAGE_TEXT[status] || '正在解析…', false);
      if (status === 'extracting_profile') stepOn(2);
      else if (status === 'deriving_segmentation' || status === 'needs_confirmation') stepOn(3);
    });
  }).then((resume) => {
    const r = window.LXR.mapResumeFacts(resume);
    hooks.saveParsedProfile(name, r, '刚刚从简历更新');
    steps.forEach((s) => { s.className = 'stp done'; });
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    upShowDone(name, ext, ((Date.now() - t0) / 1000).toFixed(1), r.count || 0, false);
    hooks.paintMe();
    hooks.applyResumeFilters(hooks.meData());
    const needsConfirm = resume.processing_status === 'needs_confirmation' || resume.segmentation_confirmed !== true;
    setResumeUploadStatus(name, needsConfirm ? STATUS_STAGE_TEXT.needs_confirmation : '', false);
    reloadResumeList(needsConfirm ? resume.id : null);
    meBusy = false;
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); });
    toast(needsConfirm ? '简历已解析，请在下方核对并确认求职画像' : '简历已上传并解析完成');
  }).catch((error) => {
    meBusy = false;
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocal && error.status === 500) {
      toast('本地只读：已改用本机解析');
      setResumeUploadStatus(name, '', false);
      upRunLocal(name, file);
      return;
    }
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    const msg = (error && (error.serverMessage || error.message)) || '请稍后重试';
    setResumeUploadStatus(name, '解析失败：' + msg, true);
    toast('上传失败：' + (error.status ? 'HTTP ' + error.status : msg));
  });
}

export function upRun(name, file) {
  if (meBusy) return;
  if (file && window.LXR && window.LXR.uploadResume) { upRunServer(name, file); return; }
  upRunLocal(name, file);
}

export function syncMeCard() {
  if (!state.bridgeApplied.profile || !state.meState.parsed) return;
  const done = $('#upDone');
  if (!done || !done.hidden) return;
  const nm = state.meState.name || '简历';
  const ex = /\.docx$/i.test(nm) ? 'DOCX' : (/\.doc$/i.test(nm) ? 'DOC' : 'PDF');
  upShowDone(nm, ex, '', state.meState.fieldsCount || 0, false);
}
