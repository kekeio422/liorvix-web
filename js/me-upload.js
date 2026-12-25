// Resume file upload flow (server async parse with local fallback) and resume list sync.
import { state, hooks, K_RES, K_RES_CUR, lsSet, applyCredits, applyBridgeResumes } from './state.js';
import { $, $$, esc, toast } from './ui.js';
import { t, onLocaleChange } from './i18n-mod.js';
import { loadResume } from './lazy-modules.js';

let meBusy = false;
let lastDone = null;
let lastUploadStatus = null;

function fileExt(name) {
  const s = String(name || '');
  return /\.docx$/i.test(s) ? 'DOCX' : (/\.doc$/i.test(s) ? 'DOC' : (/\.txt$/i.test(s) ? 'TXT' : 'PDF'));
}

export function upShowDone(name, ext, took, count, weak) {
  lastDone = { name, ext, took, count, weak };
  const upExt = $('#upExt'); if (upExt) upExt.textContent = ext;
  const upName = $('#upName'); if (upName) upName.textContent = name;
  const upSum = $('#upSum'); if (upSum) upSum.textContent = count ? t('me.upFieldsCount', { count }) : t('me.upNoText');
  const upTime = $('#upTime');
  if (upTime) {
    upTime.textContent = weak
      ? t('me.upFilenameOnly')
      : (took ? t('me.upTook', { sec: took }) : t('me.upSaved'));
  }
  const upDone = $('#upDone'); if (upDone) upDone.hidden = false;
}

function statusStageText(stage) {
  if (stage === 'uploaded') return t('res.up.stageUploaded');
  if (stage === 'parsing') return t('res.up.stageParsing');
  if (stage === 'extracting_profile') return t('res.up.stageProfile');
  if (stage === 'deriving_segmentation') return t('res.up.stageSeg');
  if (stage === 'needs_confirmation') return t('res.up.stageConfirm');
  if (stage === 'ready') return t('res.up.stageReady');
  return t('res.up.stageFallback');
}

function renderUploadStatus(name, msg, isError, confirmResumeId) {
  const boxes = [$('#resUploadStatus'), $('#meUploadStatus')].filter(Boolean);
  boxes.forEach((box) => {
    if (!msg) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.classList.toggle('is-err', Boolean(isError));
    const cta = box.id === 'meUploadStatus' && confirmResumeId && !isError
      ? '<button type="button" class="lnkbtn me-up-cta" data-me-confirm="' + esc(String(confirmResumeId)) + '">' + esc(t('me.goConfirmLink')) + '</button>'
      : '';
    box.innerHTML = '<strong>' + esc(name || t('res.up.defaultTitle')) + '</strong><span>' + esc(msg) + '</span>' + cta;
  });
}

function setResumeUploadStatus(name, opts) {
  if (!opts || (!opts.key && !opts.stage && !opts.msg)) {
    lastUploadStatus = null;
    renderUploadStatus(name, '', false, null);
    return;
  }
  lastUploadStatus = { name, ...opts };
  const msg = opts.stage
    ? statusStageText(opts.stage)
    : (opts.key ? t(opts.key, opts.vars) : opts.msg);
  renderUploadStatus(name, msg, Boolean(opts.isError), opts.confirmResumeId || null);
}

function reloadResumeList(openConfirmId) {
  if (!window.LXR || !window.LXR.resumes) return;
  window.LXR.resumes().then(() => {
    applyBridgeResumes();
    lsSet(K_RES, state.resData); lsSet(K_RES_CUR, state.resCur);
    loadResume().then(({ resume, resumeSeg }) => {
      resume.setResFilter('');
      resume.renderRes();
      if (openConfirmId && state.view === 'resume') resumeSeg.openSegPanel(openConfirmId);
    }).catch(() => {});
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
    hooks.saveParsedProfile(name, r, '__just_updated__');
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    upShowDone(name, ext, ((Date.now() - t0) / 1000).toFixed(1), r.count || 0, r.weak);
    hooks.paintMe();
    hooks.applyResumeFilters(hooks.meData());
    if (r.weak) toast(t('me.toastWeakParse'));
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

  loadResume()
    .then(({ resumeParser }) => resumeParser.readResume(file).catch(() => ({ name: resumeParser.nameFromFile(name), count: 0, weak: true, roles: [], stack: [] })))
    .then((r) => { parsed = r; if (animDone) apply(); })
    .catch(() => { parsed = { name: String(name || ''), count: 0, weak: true, roles: [], stack: [] }; if (animDone) apply(); });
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
  setResumeUploadStatus(name, { key: 'res.up.uploading', isError: false });
  window.LXR.uploadResume(file).then((resume) => {
    stepOn(1);
    setResumeUploadStatus(name, { stage: 'parsing', isError: false });
    if (window.LXR.resumes) window.LXR.resumes().catch(() => {});
    return window.LXR.waitForResume(resume.id, (status) => {
      setResumeUploadStatus(name, { stage: status || 'fallback', isError: false });
      if (status === 'extracting_profile') stepOn(2);
      else if (status === 'deriving_segmentation' || status === 'needs_confirmation') stepOn(3);
    });
  }).then((resume) => {
    const r = window.LXR.mapResumeFacts(resume);
    hooks.saveParsedProfile(name, r, '__just_updated__');
    steps.forEach((s) => { s.className = 'stp done'; });
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    upShowDone(name, ext, ((Date.now() - t0) / 1000).toFixed(1), r.count || 0, false);
    hooks.paintMe();
    hooks.applyResumeFilters(hooks.meData());
    const needsConfirm = resume.processing_status === 'needs_confirmation' || resume.segmentation_confirmed !== true;
    setResumeUploadStatus(
      name,
      needsConfirm ? { stage: 'needs_confirmation', isError: false, confirmResumeId: resume.id } : null,
    );
    reloadResumeList(needsConfirm ? resume.id : null);
    meBusy = false;
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); });
    toast(needsConfirm ? t('res.up.toastNeedsConfirm') : t('res.up.toastDone'));
  }).catch((error) => {
    meBusy = false;
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocal && error.status === 500) {
      toast(t('res.up.toastLocalFallback'));
      setResumeUploadStatus(name, null);
      upRunLocal(name, file);
      return;
    }
    $('#upSteps').hidden = true;
    $('#upAct').hidden = false;
    const msg = (error && (error.serverMessage || error.message)) || t('res.up.tryAgainLater');
    setResumeUploadStatus(name, { key: 'res.up.parseFailed', vars: { msg }, isError: true });
    toast(t('res.up.uploadFailed', { detail: error.status ? 'HTTP ' + error.status : msg }));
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
  const nm = state.meState.name || t('res.modalBadgeDefault');
  const ex = /\.docx$/i.test(nm) ? 'DOCX' : (/\.doc$/i.test(nm) ? 'DOC' : 'PDF');
  upShowDone(nm, ex, '', state.meState.fieldsCount || 0, false);
}

onLocaleChange(() => {
  const upDone = $('#upDone');
  if (lastDone && upDone && !upDone.hidden) {
    upShowDone(lastDone.name, lastDone.ext, lastDone.took, lastDone.count, lastDone.weak);
  }
  if (lastUploadStatus) {
    setResumeUploadStatus(lastUploadStatus.name, lastUploadStatus);
  }
});
