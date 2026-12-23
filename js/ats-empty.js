/* ATS 空状态：账号下还没有「已确认画像」的简历时，#v-ats 的整屏内容。
   左栏是上传 / 导入卡（拖拽上传、真实解析阶段、就地确认画像、目标岗位预选），
   助理栏是三张能力卡与三步流程。上传 / 解析 / 确认全部走 bridge 既有接口；
   能力卡里的 68 → 94 只是功能示意，不对应任何一份简历的评分。 */
import { state, hooks, K_RES, K_RES_CUR, lsSet, applyBridgeResumes, applyCredits } from './state.js';
import { $, $$, esc, toast } from './ui.js';
import { t, getLocale } from './i18n-mod.js';
import { openSegPanel, restoreSegPanel } from './resume-seg.js';
import { openAtsPanel } from './ats-workspace.js';
import { getTarget, clearTarget } from './ats-diagnose-state.js';

const MAX_SIZE = 10 * 1024 * 1024; // 与后端 MAX_RESUME_FILE_SIZE_BYTES 一致
const ACCEPT = ['.pdf', '.docx', '.txt'];
const SETTLED = ['ready', 'needs_confirmation', 'failed'];

/* 解析阶段与服务端 processing_status 一一对应；进度只来自真实状态，没有本地假计时。 */
const STAGE_KEYS = ['uploaded', 'parsing', 'extracting_profile', 'deriving_segmentation'];
const KNOWN_STAGES = new Set(['uploaded', 'parsing', 'extracting_profile', 'deriving_segmentation', 'needs_confirmation', 'ready']);

function stageLabel(key) {
  switch (key) {
    case 'uploaded': return t('ats.empty.stage.uploaded');
    case 'parsing': return t('ats.empty.stage.parsing');
    case 'extracting_profile': return t('ats.empty.stage.extracting_profile');
    case 'deriving_segmentation': return t('ats.empty.stage.deriving_segmentation');
    default: return key;
  }
}

function stageText(status) {
  switch (status) {
    case 'uploaded': return t('ats.empty.stageText.uploaded');
    case 'parsing': return t('ats.empty.stageText.parsing');
    case 'extracting_profile': return t('ats.empty.stageText.extracting_profile');
    case 'deriving_segmentation': return t('ats.empty.stageText.deriving_segmentation');
    case 'needs_confirmation': return t('ats.empty.stageText.needs_confirmation');
    case 'ready': return t('ats.empty.stageText.ready');
    default: return t('ats.empty.stageText.processing');
  }
}

/* mode：idle（上传 / 导入）| uploading（跟随服务端真实阶段）| error（可重试）
   uploadId：正在上传的那份简历，上传期间不在下方「已有简历」里重复列一行。 */
const E = { mode: 'idle', fileName: '', stage: 'uploaded', error: '', errorIsFallback: false, uploadId: '' };
let dragDepth = 0;
let watchId = '';
let watchFails = 0;
let watchStop = '';

const SV = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const I = {
  up: SV('<path d="M12 15.2V4.6"/><path d="m7.7 8.9 4.3-4.3 4.3 4.3"/><path d="M4.8 15.6v2.6a2.2 2.2 0 0 0 2.2 2.2h10a2.2 2.2 0 0 0 2.2-2.2v-2.6"/>'),
  doc: SV('<path d="M14 3.2H7.4A2.2 2.2 0 0 0 5.2 5.4v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14 3.2v5.4h4.6"/><path d="M8.6 13.4h6.8M8.6 16.8h4.4"/>'),
  docIn: SV('<path d="M14 3.2H7.4A2.2 2.2 0 0 0 5.2 5.4v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14 3.2v5.4h4.6"/><path d="M12 11.2v5.6"/><path d="m9.8 14.8 2.2 2.2 2.2-2.2"/>'),
  target: SV('<circle cx="12" cy="12" r="7.4"/><circle cx="12" cy="12" r="2.7"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6"/>'),
  x: SV('<path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4"/>'),
  gauge: SV('<path d="M4.4 17a8 8 0 1 1 15.2 0"/><path d="m12 14.4 3.4-4.6"/><circle cx="12" cy="14.8" r="1.4"/>'),
  key: SV('<circle cx="8.4" cy="15.6" r="3.9"/><path d="m11.2 12.8 8-8"/><path d="m16.6 7.4 2.5 2.5M14.1 9.9l2 2"/>'),
  trend: SV('<path d="M3.8 17.6 9.4 12l3.2 3.2L20.2 8"/><path d="M15.6 8h4.6v4.6"/>'),
  rocket: SV('<path d="M12.9 4.3c2.4-1.2 5-1.2 6.8-.9.3 1.8.3 4.4-.9 6.8-1 2-2.9 4.1-5.5 6.3l-3.4.6.6-3.4c2.2-2.6 1.2-7.4 2.4-9.4Z"/><path d="M9.2 14.9c-1.7-.5-3.4.5-4.4 3.7 3.2-1 4.2-2.7 3.7-4.4Z"/><circle cx="14.9" cy="9.1" r="1.5"/>'),
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.2 6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.8 12.4 4.6 4.6L19.2 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.4 3.4 19.6h17.2L12 4.4Z"/><path d="M12 10.2v4.2M12 17.4h.01"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.2 14.1 9.9 21.8 12l-7.7 2.1L12 21.8 9.9 14.1 2.2 12l7.7-2.1Z"/></svg>',
  curve: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6c6.2 0 9.6 2.6 10.4 8.4"/><path d="m12.2 11.6 3.4 3.2 3-3.6"/></svg>',
};
const PAPER = '<svg class="atse-pg" viewBox="0 0 48 60" fill="none" aria-hidden="true">'
  + '<path d="M6 4.8A3.8 3.8 0 0 1 9.8 1h19.4L42 13.8v41.4A3.8 3.8 0 0 1 38.2 59H9.8A3.8 3.8 0 0 1 6 55.2Z" fill="var(--sur)" stroke="var(--line-strong)" stroke-width="2"/>'
  + '<path d="M29 1.6V10a3.6 3.6 0 0 0 3.6 3.6H41" stroke="var(--line-strong)" stroke-width="2" stroke-linejoin="round"/>'
  + '<path d="M14 25h20M14 32h20M14 39h11" stroke="var(--track)" stroke-width="3" stroke-linecap="round"/></svg>';

/* ---------- 小工具 ---------- */

function resumeItems() { return (window.LXR && window.LXR.resumeItems) || []; }
function activeParsingResume() {
  return resumeItems().find((it) => it && it.realId && !it.confirmed
    && it.processingStatus && SETTLED.indexOf(it.processingStatus) < 0) || null;
}
function validate(file) {
  if (!file) return t('ats.empty.errNoFile');
  const name = String(file.name || '');
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
  if (ACCEPT.indexOf(ext) < 0) return t('ats.empty.errFormat');
  if (!file.size) return t('ats.empty.errEmptyFile');
  if (file.size > MAX_SIZE) return t('ats.empty.errTooLarge');
  return '';
}
function stageIndex(status) { const i = STAGE_KEYS.indexOf(status); return i < 0 ? STAGE_KEYS.length : i; }
function paint() { hooks.renderAtsWorkspace(); }

/* ---------- 上传卡 ---------- */

function importBtnHTML() {
  // 简历管理里一份简历都没有：按钮退化为跳过去上传，不假装能「导入」。
  return resumeItems().length
    ? '<button type="button" class="btn-ghost atse-btn" data-atse-import><i class="ic">' + I.docIn + '</i>' + esc(t('ats.empty.importBtn')) + '</button>'
    : '<button type="button" class="btn-ghost atse-btn" data-go="resume"><i class="ic">' + I.docIn + '</i>' + esc(t('ats.empty.importBtn')) + '</button>';
}

function idleZoneHTML() {
  return '<div class="atse-zone" data-atse-drop>'
    + '<input type="file" id="atsUpFile" accept=".pdf,.docx,.txt" hidden>'
    + '<div class="atse-zone-in">'
    + '<div class="atse-doc" aria-hidden="true">' + PAPER
    + '<span class="bd">' + I.up + '</span><span class="sp a">' + I.spark + '</span><span class="sp b">' + I.spark + '</span></div>'
    + '<h3 class="atse-zone-t">' + esc(t('ats.empty.dropTitle')) + '</h3>'
    + '<p class="atse-zone-s">' + esc(t('ats.empty.dropSub')) + '</p>'
    + '<div class="atse-zone-acts">'
    + '<button type="button" class="btn-lime atse-btn" data-atse-pick><i class="ic">' + I.up + '</i>' + esc(t('ats.empty.pickFileBtn')) + '</button>'
    + importBtnHTML()
    + '</div></div></div>';
}

function progressHTML(fileName, stage) {
  const curStage = stage || E.stage || 'uploaded';
  const curName = fileName || E.fileName || t('ats.empty.resumeFallback');
  const idx = stageIndex(curStage);
  const steps = STAGE_KEYS.map((key, i) => (
    '<li class="atse-step' + (i < idx ? ' done' : i === idx ? ' on' : '') + '"'
    + (i === idx ? ' aria-current="step"' : '') + '><i></i><span>' + esc(stageLabel(key)) + '</span></li>'
  )).join('');
  return '<div class="atse-zone is-busy" data-atse-drop>'
    + '<div class="atse-zone-in"><div class="atse-upf"><i class="ic">' + I.doc + '</i><b>' + esc(curName) + '</b>'
    + '<span id="atseUpStatus" aria-live="polite">' + esc(stageText(curStage)) + '</span></div>'
    + '<ol class="atse-steps">' + steps + '</ol></div></div>';
}

function errorZoneHTML() {
  const errMsg = E.errorIsFallback ? t('ats.empty.errRetryLater') : E.error;
  return '<div class="atse-zone is-err" data-atse-drop>'
    + '<div class="atse-zone-in"><i class="ic atse-err-ic">' + I.warn + '</i>'
    + '<h3 class="atse-zone-t">' + esc(t('ats.empty.errZoneTitle')) + '</h3>'
    + '<p class="atse-zone-s atse-err-tx">' + esc(E.fileName) + ' · ' + esc(errMsg) + '</p>'
    + '<div class="atse-zone-acts">'
    + '<button type="button" class="btn-lime atse-btn" data-atse-retry><i class="ic">' + I.up + '</i>' + esc(t('ats.empty.reselectBtn')) + '</button>'
    + '<button type="button" class="btn-ghost atse-btn" data-atse-cancel>' + esc(t('ats.empty.cancelBtn')) + '</button>'
    + '</div></div></div>';
}

/* 阶段推进只做局部更新：整块重绘会打断焦点，也没必要。 */
function paintStage(stage) {
  const nextStage = stage || E.stage;
  const box = $('#atseUpStatus');
  if (!box) return;
  box.textContent = stageText(nextStage);
  const idx = stageIndex(nextStage);
  $$('#atsDashL .atse-step').forEach((li, i) => {
    li.classList.toggle('done', i < idx);
    li.classList.toggle('on', i === idx);
    if (i === idx) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

/* 已有但还不能用的简历：待确认画像 / 解析中 / 解析失败，逐份给出下一步。 */
function haveHTML(parsingItem) {
  const uploading = (it) => (E.mode === 'uploading' && (String(it.realId) === E.uploadId || it.name === E.fileName))
    || (parsingItem && String(it.realId) === String(parsingItem.realId));
  const items = resumeItems().filter((it) => it && it.realId && !it.confirmed && !uploading(it));
  if (!items.length) return '';
  const pending = items.filter((it) => it.needsConfirmation).length;
  const head = pending
    ? t('ats.empty.havePending', { count: pending })
    : t('ats.empty.haveParsing');
  const rows = items.slice(0, 4).map((it) => {
    const st = it.processingStatus;
    let tag = '<em class="rtag warn">' + esc(t('ats.empty.tagParsing')) + '</em>';
    let act = '';
    if (st === 'failed') {
      tag = '<em class="rtag err">' + esc(t('ats.empty.tagFailed')) + '</em>';
      act = '<button type="button" class="btn-ghost atse-row-btn" data-rreparse="' + esc(it.realId) + '">' + esc(t('ats.empty.reparseBtn')) + '</button>';
    } else if (it.needsConfirmation) {
      tag = '<em class="rtag warn">' + esc(t('ats.empty.tagPendingConfirm')) + '</em>';
      act = '<button type="button" class="btn-lime atse-row-btn" data-atse-confirm="' + esc(it.realId) + '">' + esc(t('ats.empty.confirmBtn')) + '</button>';
    }
    return '<li class="atse-row"' + (it.processingError ? ' title="' + esc(it.processingError) + '"' : '') + '>'
      + '<i class="ic">' + I.doc + '</i><span class="nm">' + esc(it.name) + '</span>' + tag + act + '</li>';
  }).join('');
  return '<div class="atse-have"><div class="atse-have-h"><b>' + esc(head) + '</b>'
    + (pending ? '<span>' + esc(t('ats.empty.havePendingHint')) + '</span>' : '') + '</div>'
    + '<ul class="atse-rows">' + rows + '</ul></div>';
}

function targetHTML() {
  // 预选的目标就是一条「只有岗位、没有简历」的常规目标（ats-diagnose-state 持久化），简历确认后自动接上。
  const target = getTarget();
  const label = target ? [target.targetCompany, target.targetPosition].filter(Boolean).join(' — ') : '';
  return '<div class="atse-target">'
    + '<span class="atse-target-k"><i class="ic">' + I.target + '</i>'
    + esc(t('ats.common.targetRole')) + '<em>' + esc(t('ats.empty.optional')) + '</em>' + esc(t('ats.common.colon')) + '</span>'
    + '<div class="atse-target-f">'
    + '<button type="button" class="atse-target-btn' + (label ? ' on' : '') + '" data-atse-target' + (label ? ' title="' + esc(label) + '"' : '') + '>'
    + '<span>' + esc(label ? t('ats.empty.preselected', { label }) : t('ats.empty.targetPlaceholder')) + '</span>'
    + '<i class="chev">' + I.chev + '</i></button>'
    + (label ? '<button type="button" class="atse-target-x" data-atse-target-clear aria-label="' + esc(t('ats.empty.clearTargetAria')) + '">' + I.x + '</button>' : '')
    + '</div></div>';
}

function cardHTML() {
  const parsing = E.mode === 'idle' ? activeParsingResume() : null;
  let zone = idleZoneHTML();
  if (E.mode === 'uploading') zone = progressHTML(E.fileName, E.stage);
  else if (E.mode === 'error') zone = errorZoneHTML();
  else if (parsing) zone = progressHTML(parsing.name, parsing.processingStatus);
  return '<div class="atsd-card atse-up">'
    + '<h2 class="atse-up-h">' + esc(t('ats.empty.cardTitle')) + '</h2>'
    + '<p class="atse-up-sub">' + esc(t('ats.empty.cardSub')) + '</p>'
    + zone + haveHTML(parsing)
    + '<div class="res-seg-panel" id="atsSegPanel" hidden></div>'
    + targetHTML()
    + '</div>';
}

/* ---------- 能力卡与三步流程（纯示意，不读任何接口） ---------- */

function promoHTML() {
  const ring = (v, hi) => '<span class="atse-ring' + (hi ? ' hi' : '') + '" style="--p:' + v + '">'
    + '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="bg" cx="22" cy="22" r="18"/>'
    + '<circle class="fg" cx="22" cy="22" r="18" pathLength="100"/></svg><b>' + v + '</b></span>';
  const chip = (kind, icon, text) => '<span class="c' + (kind ? ' ' + kind : '') + '">' + icon + esc(text) + '</span>';
  const bar = (w) => '<i' + (w ? ' class="' + w + '"' : '') + '></i>';
  const feats = [
    {
      icon: I.gauge, title: t('ats.empty.feat1Title'),
      desc: t('ats.empty.feat1Desc'),
      ill: '<div class="atse-score">' + ring(68) + '<i class="atse-arrow">→</i>' + ring(94, true)
        + '<span class="atse-spark a">' + I.spark + '</span><span class="atse-spark b">' + I.spark + '</span></div>',
    },
    {
      icon: I.key, title: t('ats.empty.feat2Title'),
      desc: t('ats.empty.feat2Desc'),
      ill: '<div class="atse-chips">' + chip('', '', t('ats.empty.illJdHard')) + chip('ok', I.check, t('ats.empty.illCovered'))
        + chip('bad', I.warn, t('ats.empty.illMissing')) + chip('ok', I.check, t('ats.empty.illEmbedded')) + '</div>',
    },
    {
      icon: I.trend, title: t('ats.empty.feat3Title'),
      desc: t('ats.empty.feat3Desc'),
      ill: '<div class="atse-rewrite"><span class="atse-spark tr">' + I.trend + '</span>'
        + '<div class="atse-paper">' + bar() + bar('s') + bar() + bar('s') + '</div>'
        + '<i class="atse-curve">' + I.curve + '</i>'
        + '<div class="atse-paper b">' + bar('k') + bar('k') + bar() + bar('s') + '<span class="ok">' + I.check + '</span></div></div>',
    },
  ];
  return '<div class="atse-feats">' + feats.map((f) => (
    '<div class="atsd-card atse-feat"><div class="atse-ill" aria-hidden="true">' + f.ill + '</div>'
    + '<h3 class="atse-feat-t"><i class="ic">' + f.icon + '</i>' + esc(f.title) + '</h3>'
    + '<p class="atse-feat-d">' + esc(f.desc) + '</p></div>'
  )).join('') + '</div>'
    + '<div class="atse-flow"><span class="atse-flow-lead"><i class="ic">' + I.rocket + '</i>' + esc(t('ats.empty.flowLead')) + '</span>'
    + '<ol><li><b>1</b>' + esc(t('ats.empty.flowStep1')) + '</li><li><b>2</b>' + esc(t('ats.empty.flowStep2')) + '</li>'
    + '<li><b>3</b>' + esc(t('ats.empty.flowStep3')) + '</li></ol></div>';
}

/* ---------- 画到页面上 ---------- */

/* 空状态 / 诊断台切换：空状态让左栏占满整行，并收起没有意义的「重新上传简历」。 */
export function setAtsEmptyMode(on) {
  const dash = $('#atsDash');
  if (dash) dash.classList.toggle('is-empty', on);
  if (!on) {
    const L = $('#atsDashL'); if (L) delete L.dataset.atseSig;
    const A = $('#atsDashA'); if (A) delete A.dataset.atsePromo;
  }
}

export function paintAtsEmpty(L) {
  const A = $('#atsDashA');
  if (window.LXR && window.LXR.resumesReady) applyBridgeResumes();
  const nextCard = cardHTML();
  if (L.dataset.atseSig !== nextCard) {
    L.innerHTML = nextCard;
    L.dataset.atseSig = nextCard;
  }
  if (A) {
    const loc = getLocale();
    if (A.dataset.atsePromo !== loc) { A.innerHTML = promoHTML(); A.dataset.atsePromo = loc; }
    A.hidden = false;
  }
  restoreSegPanel();
  watchProcessing();
}

/* ---------- 上传 / 跟随解析 ---------- */

function syncResumes() {
  if (!window.LXR || typeof window.LXR.resumes !== 'function') return Promise.resolve();
  return window.LXR.resumes().then(() => {
    applyBridgeResumes();
    lsSet(K_RES, state.resData);
    lsSet(K_RES_CUR, state.resCur);
    hooks.renderRes();
  });
}

function pickFile() { const input = $('#atsUpFile'); if (input) input.click(); }

function openConfirm(realId) {
  const it = resumeItems().find((r) => String(r.realId) === String(realId));
  if (!it) return;
  if (it.processingStatus === 'failed') { toast(t('ats.empty.toastParseFailed')); return; }
  if (it.processingStatus && SETTLED.indexOf(it.processingStatus) < 0) { toast(t('ats.empty.toastStillParsing')); return; }
  openSegPanel(String(realId));
}

/* 「从简历管理导入」：优先当前「ATS 使用中」那版，其次主简历。 */
function importExisting() {
  const items = resumeItems().filter((it) => it && it.realId);
  const it = items.find((r) => r.id === state.resCur) || items.find((r) => r.isPrimary) || items[0];
  if (!it) { hooks.go('resume'); return; }
  openConfirm(String(it.realId));
}

function startUpload(file) {
  if (E.mode === 'uploading') return;
  const bad = validate(file);
  if (bad) { toast(bad); return; }
  if (!window.LXR || typeof window.LXR.uploadResume !== 'function' || typeof window.LXR.waitForResume !== 'function') {
    toast(t('ats.empty.toastUploadUnavailable'));
    return;
  }
  E.mode = 'uploading'; E.uploadId = ''; E.fileName = String(file.name || t('ats.empty.resumeFallback')); E.stage = 'uploaded'; E.error = ''; E.errorIsFallback = false;
  paint();
  window.LXR.uploadResume(file)
    .then((resume) => {
      E.uploadId = String(resume.id);
      return window.LXR.waitForResume(resume.id, (status) => {
        if (!KNOWN_STAGES.has(status)) return;
        E.stage = status;
        paintStage();
      }).then((ready) => syncResumes().then(() => ready));
    })
    .then((resume) => {
      E.mode = 'idle'; E.stage = 'uploaded';
      paint();
      // 已确认的简历会直接进诊断台；其余的就在上传卡里就地确认画像。
      if (resume.segmentation_confirmed === true && resume.processing_status === 'ready') toast(t('ats.empty.toastUploadReady'));
      else openConfirm(String(resume.id));
      if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); }).catch(() => {});
    })
    .catch((error) => {
      E.mode = 'error';
      const msg = error && (error.serverMessage || error.message);
      E.error = msg || '';
      E.errorIsFallback = !msg;
      paint();
    });
}

/* 落到本页时已有简历在解析：被动跟随它的真实进度，完成后出现在待确认列表里。
   同一份简历连续两次没跟下来（超时 / 失败）就停，不为它空转轮询。 */
function watchProcessing() {
  const it = resumeItems().find((r) => r && r.realId
    && r.processingStatus && SETTLED.indexOf(r.processingStatus) < 0);
  const id = it ? String(it.realId) : '';
  if (id && watchStop && id !== watchStop) { watchStop = ''; watchFails = 0; }
  if (!id || id === watchId || id === watchStop || E.mode === 'uploading') return;
  if (!window.LXR || typeof window.LXR.waitForResume !== 'function') return;
  watchId = id;
  let ok = true;
  window.LXR.waitForResume(it.realId, (status) => {
    if (!KNOWN_STAGES.has(status)) return;
    it.processingStatus = status;
    paintStage(status);
  })
    .catch(() => { ok = false; })
    .then(() => syncResumes())
    .then(() => {
      watchId = '';
      watchFails = ok ? 0 : watchFails + 1;
      if (watchFails >= 2) watchStop = id;
      paint();
    }, () => { watchId = ''; paint(); });
}

/* ---------- 事件（全部委托，整块重绘后不用重新绑定） ---------- */

export function handleAtsEmptyClick(e) {
  const evTarget = e.target;
  if (evTarget.closest('[data-atse-pick]')) { pickFile(); return true; }
  if (evTarget.closest('[data-atse-import]')) { importExisting(); return true; }
  const confirm = evTarget.closest('[data-atse-confirm]');
  if (confirm) { openConfirm(confirm.dataset.atseConfirm); return true; }
  if (evTarget.closest('[data-atse-retry]')) { pickFile(); return true; }
  if (evTarget.closest('[data-atse-cancel]')) { E.mode = 'idle'; E.error = ''; E.errorIsFallback = false; E.fileName = ''; paint(); return true; }
  if (evTarget.closest('[data-atse-target-clear]')) { clearTarget(); return true; }
  if (evTarget.closest('[data-atse-target]')) { openAtsPanel('target'); return true; }
  // 点虚线框的任意空白处等同「选择本地上传」；框内其它按钮各走各的（如 data-go="resume"）。
  if (evTarget.closest('[data-atse-drop]') && !evTarget.closest('button')) { pickFile(); return true; }
  return false;
}

export function bindAtsEmpty() {
  const root = $('#v-diag') || $('#v-ats');
  if (!root) return;
  const zoneOf = (e) => e.target.closest('[data-atse-drop]');
  root.addEventListener('dragenter', (e) => {
    const z = zoneOf(e);
    if (!z) return;
    e.preventDefault();
    dragDepth++;
    z.classList.add('is-drag');
  });
  root.addEventListener('dragover', (e) => { if (zoneOf(e)) e.preventDefault(); });
  root.addEventListener('dragleave', (e) => {
    const z = zoneOf(e);
    if (!z) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) z.classList.remove('is-drag');
  });
  root.addEventListener('drop', (e) => {
    const z = zoneOf(e);
    if (!z) return;
    e.preventDefault();
    dragDepth = 0;
    z.classList.remove('is-drag');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) startUpload(f);
  });
  root.addEventListener('change', (e) => {
    if (!e.target || e.target.id !== 'atsUpFile') return;
    const f = e.target.files && e.target.files[0];
    e.target.value = ''; // 同一个文件再选一次也要能触发 change
    if (f) startUpload(f);
  });
}
