import { K_OPT, findJob, hooks, lsSet, state } from './state.js';
import { $, go, toast } from './ui.js';
import { addQueue, isAtsOptimized, isDone, markMockDismissed, paintBadges, persist, renderQueue } from './queue.js';
import { t } from './i18n-mod.js';

let askCtx = null;
let delCtx = null;
let clrCtx = null;
let gdK = null;

export function openAsk(type, k) {
  const j = findJob(k);
  if (!j) return;
  askCtx = { type, k };
  $('#askBadge').textContent = type === 'ats' ? 'ATS OPTIMIZE' : 'AI MOCK';
  $('#askTitle').textContent = type === 'ats' ? t('qmodal.askAtsTitle') : t('qmodal.askMockTitle');
  $('#askTile').textContent = j.i;
  $('#askJob').textContent = j.title;
  $('#askMeta').textContent = [j.c, j.city].filter(Boolean).join(' · ');
  $('#askNote').textContent = type === 'ats' ? t('qmodal.askAtsNote') : t('qmodal.askMockNote');
  $('#askLater').textContent = type === 'ats' ? t('qmodal.askAtsLater') : t('qmodal.askMockLater');
  $('#askNow').textContent = type === 'ats' ? t('qmodal.askAtsNow') : t('qmodal.askMockNow');
  $('#askMask').classList.add('on');
}

export function closeAsk() {
  $('#askMask').classList.remove('on');
  askCtx = null;
}

export function openDel(type, k) {
  const j = findJob(k);
  if (!j) return;
  delCtx = { type, k };
  $('#delBadge').textContent = type === 'ats' ? t('qmodal.delAtsBadge') : t('qmodal.delMockBadge');
  $('#delTile').textContent = j.i;
  $('#delJob').textContent = j.title;
  $('#delMeta').textContent = [j.c, j.city].filter(Boolean).join(' · ');
  $('#delNote').textContent = type === 'ats' ? t('qmodal.delAtsNote') : t('qmodal.delMockNote');
  $('#delMask').classList.add('on');
}

export function closeDel() {
  $('#delMask').classList.remove('on');
  delCtx = null;
}

export function doRemove(type, k, verbose) {
  state.que[type] = state.que[type].filter((x) => x.k !== k);
  if (type === 'ats') { state.opt.delete(k); lsSet(K_OPT, Array.from(state.opt)); }
  else { markMockDismissed(k); }
  persist(type);
  renderQueue(type);
  if (type === 'ats') renderQueue('mock');
  hooks.renderJobs();
  toast(verbose ? (type === 'ats' ? t('qmodal.removedAtsDone') : t('qmodal.removedMockDone'))
    : (type === 'ats' ? t('qmodal.removedAts') : t('qmodal.removedMock')));
}

export function confirmDel() {
  const dc = delCtx;
  closeDel();
  if (dc) doRemove(dc.type, dc.k, true);
}

export function onAskNow() {
  if (!askCtx) return;
  const type = askCtx.type, k = askCtx.k;
  closeAsk();
  if (type === 'ats') { hooks.startOpt(k); return; }
  startMockJob(k);
  hooks.renderJobs();
}

export function openGuard(k) {
  const j = findJob(k);
  if (!j) return false;
  gdK = k;
  const tile = $('#gdTile'), job = $('#gdJob'), meta = $('#gdMeta');
  if (tile) tile.textContent = j.i || (j.c ? j.c[0] : 'M');
  if (job) job.textContent = j.title || t('detail.targetRoleFallback');
  if (meta) meta.textContent = [j.c, j.city].filter(Boolean).join(' · ');
  const mask = $('#gdMask');
  if (mask) mask.classList.add('on');
  return true;
}

export function closeGuard() {
  const mask = $('#gdMask');
  if (mask) mask.classList.remove('on');
  gdK = null;
}

export function guardStartRaw() {
  const k = gdK;
  if (!k) return;
  closeGuard();
  startMockJob(k, { skipGuard: true });
  toast(t('qmodal.guardRawToast'));
}

export function guardGoAts() {
  const k = gdK;
  if (!k) return;
  closeGuard();
  if (typeof hooks.startOpt === 'function') hooks.startOpt(k);
  toast(t('qmodal.guardAtsToast'));
}

/**
 * Mock 的唯一入口：未做过 ATS 优化的岗位先弹出 #gdMask 引导，确认后进 L2 面试准备台。
 * 不再回退到已废弃的 #mockRunner 卡片，避免岗位缺编号或按钮失灵导致界面卡死。
 */
export function startMockJob(k, opts) {
  const skip = Boolean(opts && opts.skipGuard);
  if (!skip && k && !isAtsOptimized(k) && !isDone('mock', k) && $('#gdMask')) {
    if (openGuard(k)) return true;
  }
  if (k) addQueue('mock', k, 'wait');
  go('mock');
  if (typeof hooks.selectMockJob === 'function' && hooks.selectMockJob(k)) return true;
  const runner = $('#mockRunner');
  if (runner) { runner.hidden = true; runner.innerHTML = ''; }
  const setup = $('#mockSetup');
  if (setup) setup.hidden = false;
  const box = $('#mockBox');
  if (box) box.hidden = false;
  toast(t('qmodal.missingJobToast'));
  return false;
}

export function onAskLater() {
  if (!askCtx) return;
  const type = askCtx.type, k = askCtx.k;
  addQueue(type, k, 'wait');
  closeAsk();
  renderQueue(type);
  hooks.renderJobs();
  toast(type === 'ats' ? t('qmodal.addedLaterAts') : t('qmodal.addedLaterMock'));
}

export function openClear(type) {
  clrCtx = type;
  const all = state.que[type];
  const offN = all.filter((x) => state.offJobs.has(x.k)).length;
  const liveArr = all.filter((x) => !state.offJobs.has(x.k));
  const doneN = liveArr.filter((x) => x.s === 'done').length;
  const waitN = liveArr.length - doneN;
  $('#clrTitle').textContent = type === 'ats' ? t('qmodal.clrAtsTitle') : t('qmodal.clrMockTitle');
  $('#clrNote').innerHTML = all.length
    ? t(type === 'ats' ? 'qmodal.clrNoteAts' : 'qmodal.clrNoteMock', { all: all.length, wait: waitN, done: doneN, off: offN })
    : t('qmodal.clrEmpty');
  $('#clrMask').classList.add('on');
}

export function closeClear() {
  clrCtx = null;
  $('#clrMask').classList.remove('on');
}

export function doClear(type) {
  if (type === 'ats') {
    state.que.ats = [];
    persist('ats');
    state.opt.clear();
    lsSet(K_OPT, Array.from(state.opt));
    state.runCtx.ats = null;
    renderQueue('ats');
    hooks.renderJobs();
    toast(t('qmodal.clearedAts'));
  } else {
    const keys = state.que.mock.map((x) => x.k);
    state.que.mock = [];
    keys.forEach((k) => { markMockDismissed(k); });
    persist('mock');
    state.runCtx.mock = null;
    const mRunner = $('#mockRunner');
    if (mRunner) { mRunner.hidden = true; mRunner.innerHTML = ''; }
    const mSetup = $('#mockSetup');
    if (mSetup) mSetup.hidden = false;
    const mBox = $('#mockBox');
    if (mBox) mBox.hidden = false;
    renderQueue('mock');
    hooks.renderJobs();
    toast(t('qmodal.clearedMock'));
  }
  paintBadges();
}

export function confirmClear() {
  const t = clrCtx;
  closeClear();
  if (t) doClear(t);
}
