// Resume file upload flow (server async parse with local fallback) and resume list sync.
import { state, hooks, K_RES, K_RES_CUR, lsSet, applyCredits } from './state.js';
import { $, $$, toast } from './ui.js';
import { readResume, nameFromFile } from './resume-parser.js';
import { renderRes } from './resume.js';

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

function reloadResumeList() {
  if (!window.LXR || !window.LXR.resumes) return;
  window.LXR.resumes().then((items) => {
    state.resData = { folders: [{ id: 'f0', name: '默认' }], items };
    if (!state.resData.items.some((it) => it.id === state.resCur)) {
      state.resCur = state.resData.items.length ? state.resData.items[0].id : '';
    }
    lsSet(K_RES, state.resData); lsSet(K_RES_CUR, state.resCur);
    renderRes();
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
  window.LXR.uploadResume(file).then((resume) => {
    stepOn(1);
    return window.LXR.waitForResume(resume.id, (status) => {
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
    reloadResumeList();
    meBusy = false;
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); });
    toast('简历已上传并解析完成');
  }).catch((error) => {
    meBusy = false;
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocal && error.status === 500) {
      toast('本地只读：已改用本机解析');
      upRunLocal(name, file);
      return;
    }
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    toast('上传失败：' + (error.status ? 'HTTP ' + error.status : (error.message || '请稍后重试')));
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
