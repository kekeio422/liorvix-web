import { K_OPT, findJob, hooks, lsSet, state } from './state.js';
import { $, go, toast } from './ui.js';
import { addQueue, isAtsOptimized, isDone, markMockDismissed, paintBadges, persist, renderQueue } from './queue.js';

let askCtx = null;
let delCtx = null;
let clrCtx = null;
let gdK = null;

export function openAsk(type, k) {
  const j = findJob(k);
  if (!j) return;
  askCtx = { type, k };
  $('#askBadge').textContent = type === 'ats' ? 'ATS OPTIMIZE' : 'AI MOCK';
  $('#askTitle').textContent = type === 'ats' ? '现在就开始 ATS 优化吗？' : '现在就开始 AI Mock 吗？';
  $('#askTile').textContent = j.i;
  $('#askJob').textContent = j.title;
  $('#askMeta').textContent = j.c + ' · ' + j.city;
  $('#askNote').textContent = '现在开始会直接进入' + (type === 'ats' ? '优化页' : '模拟练习页') + '；也可以先放进列表，等准备好再来处理。';
  $('#askLater').textContent = type === 'ats' ? '稍后优化' : '稍后练习';
  $('#askNow').textContent = type === 'ats' ? '立即优化' : '立即开始';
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
  $('#delBadge').textContent = type === 'ats' ? '删除 ATS 记录' : '删除模拟记录';
  $('#delTile').textContent = j.i;
  $('#delJob').textContent = j.title;
  $('#delMeta').textContent = j.c + ' · ' + j.city;
  $('#delNote').textContent = type === 'ats'
    ? '删除后，这个岗位的 ATS 优化结果和历次快照（每一版的关键词命中）都会一并删除，且无法恢复。AI Mock 里的模拟记录不受影响。'
    : '删除后，这个岗位的模拟记录和面试报告（分项评分、逐题回答）都会一并删除，且无法恢复。ATS 优化记录不受影响。';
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
  toast(verbose ? (type === 'ats' ? '已删除这条 ATS 记录' : '已删除这条模拟记录')
    : (type === 'ats' ? '已从这个岗位移除 ATS 优化' : '已从这个岗位移除 AI Mock'));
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
  if (job) job.textContent = j.title || '目标岗位';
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
  toast('已按当前简历进入面试准备页');
}

export function guardGoAts() {
  const k = gdK;
  if (!k) return;
  closeGuard();
  if (typeof hooks.startOpt === 'function') hooks.startOpt(k);
  toast('已切到 ATS 优化，完成后回到 AI Mock 即可用优化版出题');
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
  toast('未找到该岗位的完整信息，可点击「从公司库选岗」重新选择');
  return false;
}

export function onAskLater() {
  if (!askCtx) return;
  const type = askCtx.type, k = askCtx.k;
  addQueue(type, k, 'wait');
  closeAsk();
  renderQueue(type);
  hooks.renderJobs();
  toast('已放入' + (type === 'ats' ? ' ATS 优化' : ' AI Mock') + '列表，随时可以从左侧进入');
}

export function openClear(type) {
  clrCtx = type;
  const all = state.que[type];
  const offN = all.filter((x) => state.offJobs.has(x.k)).length;
  const liveArr = all.filter((x) => !state.offJobs.has(x.k));
  const doneN = liveArr.filter((x) => x.s === 'done').length;
  const waitN = liveArr.length - doneN;
  $('#clrTitle').textContent = '清空' + (type === 'ats' ? ' ATS 优化' : ' AI Mock ') + '列表？';
  $('#clrNote').innerHTML = all.length
    ? '队列内共 <b>' + all.length + '</b> 份记录（待' + (type === 'ats' ? '优化' : '模拟') + ' ' + waitN + ' 份、' + (type === 'ats' ? '已完成' : '已模拟') + ' ' + doneN + ' 份、已下线 ' + offN + ' 份），清空后会从队列、岗位状态和结果入口一起移除。'
    : '当前队列里没有记录。';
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
    toast('已清空 ATS 列表，岗位恢复为「ATS 优化」');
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
    toast('已清空 AI Mock 列表，岗位恢复为「AI Mock」');
  }
  paintBadges();
}

export function confirmClear() {
  const t = clrCtx;
  closeClear();
  if (t) doClear(t);
}
