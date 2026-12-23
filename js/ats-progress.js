// ATS 优化进度 UI：阶段文案与进度完全由服务端 SSE 的 stage / progress 事件驱动。
// 旧 JSON 回退时保持「进行中」初始态，不伪造逐阶段完成。
import { esc } from './ui.js';
import { t } from './i18n-mod.js';

/* at = 该阶段到达时的进度百分比；generate 是唯一带真实子进度的阶段，
   cap 把它限制在 92%，未收到 result 前进度条永远不会到 100%。 */
export const OPT_STAGES = [
  { key: 'precheck', get label() { return t('ats.progress.stage.precheck'); }, at: 8 },
  { key: 'diagnose', get label() { return t('ats.progress.stage.diagnose'); }, at: 20 },
  { key: 'generate', get label() { return t('ats.progress.stage.generate'); }, at: 30, cap: 92 },
  { key: 'verify', get label() { return t('ats.progress.stage.verify'); }, at: 94 },
  { key: 'score', get label() { return t('ats.progress.stage.score'); }, at: 96 },
  { key: 'save', get label() { return t('ats.progress.stage.save'); }, at: 98 },
];

function stageMessage(key, fallbackLabel) {
  switch (key) {
    case 'precheck': return t('ats.progress.msg.precheck');
    case 'diagnose': return t('ats.progress.msg.diagnose');
    case 'generate': return t('ats.progress.msg.generate', { chars: 0 });
    case 'verify': return t('ats.progress.msg.verify');
    case 'score': return t('ats.progress.msg.score');
    case 'save': return t('ats.progress.msg.save');
    default: return t('ats.progress.msg.generic', { label: fallbackLabel || key });
  }
}

let stageIndex = -1;
let expectedChars = 0;
let elapsedTimer = null;
let startedAt = 0;

function stageIndexOf(key) {
  for (let i = 0; i < OPT_STAGES.length; i++) {
    if (OPT_STAGES[i].key === key) return i;
  }
  return -1;
}

function setWidth(pct) {
  const fill = document.getElementById('optFill');
  if (!fill) return;
  const value = Math.max(0, Math.min(100, Math.round(pct)));
  fill.style.width = value + '%';
  const bar = document.getElementById('optBar');
  if (bar) bar.setAttribute('aria-valuenow', String(value));
}

function setSub(text) {
  const sub = document.getElementById('optSub');
  if (sub) sub.textContent = text;
}

function paintSteps(active) {
  OPT_STAGES.forEach((stage, i) => {
    const li = document.getElementById('os' + i);
    if (!li) return;
    li.classList.toggle('done', i < active);
    li.classList.toggle('on', i === active);
    if (i === active) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

function paintElapsed() {
  const el = document.getElementById('optElapsed');
  if (!el || !startedAt) return;
  el.textContent = t('ats.progress.elapsed', { sec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) });
}

export function stopOptProgress() {
  if (elapsedTimer) clearInterval(elapsedTimer);
  elapsedTimer = null;
}

/* 每次发起优化、渲染完进度骨架后调用：重置状态并开始计时。 */
export function resetOptProgress() {
  stopOptProgress();
  stageIndex = -1;
  expectedChars = 0;
  startedAt = Date.now();
  const wrap = document.getElementById('optWrap');
  if (wrap) wrap.dataset.stage = '';
  paintSteps(-1);
  setWidth(0);
  setSub(t('ats.progress.submitting'));
  const elapsed = document.getElementById('optElapsed');
  if (elapsed) elapsed.textContent = '';
  elapsedTimer = setInterval(paintElapsed, 1000);
}

export function applyOptEvent(event) {
  if (!event || typeof event !== 'object') return;
  if (event.type === 'stage') {
    const idx = stageIndexOf(event.stage);
    if (idx < 0 || idx <= stageIndex) return;
    const stage = OPT_STAGES[idx];
    stageIndex = idx;
    paintSteps(idx);
    setWidth(stage.at);
    const wrap = document.getElementById('optWrap');
    if (wrap) wrap.dataset.stage = stage.key;
    if (stage.key === 'generate') {
      const exp = Number(event.expectedChars);
      expectedChars = Number.isFinite(exp) && exp > 0 ? exp : 0;
    }
    setSub(stageMessage(stage.key, stage.label));
    return;
  }
  if (event.type === 'progress') {
    const chars = Math.max(0, Math.floor(Number(event.chars) || 0));
    const gen = stageIndexOf('generate');
    /* progress 只服务 generate 阶段；阶段已经推进或尚未到达时不许倒退/抢跑。 */
    if (gen < 0 || stageIndex !== gen) return;
    const exp = Number(event.expectedChars);
    if (Number.isFinite(exp) && exp > 0) expectedChars = exp;
    const ratio = expectedChars > 0 ? Math.min(1, chars / expectedChars) : 0;
    const stage = OPT_STAGES[gen];
    setWidth(stage.at + (stage.cap - stage.at) * ratio);
    setSub(t('ats.progress.msg.generate', { chars }));
  }
}

/* result 到达后调用：收尾计时并把进度条补到 100%，随后由 ats.js 渲染左右对照。 */
export function finishOptProgress() {
  stopOptProgress();
  setWidth(100);
  paintSteps(OPT_STAGES.length);
}

export function optStageHTML(jobTitle) {
  return '<div class="optwrap" id="optWrap">'
    + '<div class="optbig">' + esc(t('ats.progress.rewritingTitle', { title: jobTitle })) + '</div>'
    + '<div class="optsub"><span id="optSub">' + esc(t('ats.progress.submitting')) + '</span>'
    + '<span class="optelapsed" id="optElapsed"></span></div>'
    + '<div class="optbar" id="optBar" role="progressbar" aria-label="' + esc(t('ats.progress.ariaBar')) + '" '
    + 'aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="optFill"></i></div>'
    + '<ul class="optsteps">' + OPT_STAGES.map((stage, i) => (
      '<li class="ostep" id="os' + i + '"><span class="ok">✓</span><span>' + esc(stage.label) + '</span></li>'
    )).join('') + '</ul>'
    + '<div class="ractions"><button type="button" class="btn-ghost" data-ats-cancel>' + esc(t('ats.progress.cancel')) + '</button></div></div>';
}
