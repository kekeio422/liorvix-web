// ATS 优化进度 UI：阶段文案与进度完全由服务端 SSE 的 stage / progress 事件驱动。
// 旧 JSON 回退时保持「进行中」初始态，不伪造逐阶段完成。
import { esc } from './ui.js';

/* at = 该阶段到达时的进度百分比；generate 是唯一带真实子进度的阶段，
   cap 把它限制在 92%，未收到 result 前进度条永远不会到 100%。 */
export const OPT_STAGES = [
  { key: 'precheck', label: '校验简历与目标岗位', at: 8 },
  { key: 'diagnose', label: 'ATS 诊断与关键词提取', at: 20 },
  { key: 'generate', label: 'AI 改写简历条目', at: 30, cap: 92 },
  { key: 'verify', label: '溯源校验与同口径评分', at: 94 },
  { key: 'score', label: '同口径评分', at: 96 },
  { key: 'save', label: '保存优化版本', at: 98 },
];

const STAGE_MESSAGE = {
  precheck: '正在校验简历与目标岗位…',
  diagnose: '正在做 ATS 诊断与关键词提取…',
  generate: 'AI 正在生成… 已生成 0 字',
  verify: '正在做溯源校验与同口径评分…',
  score: '正在按同一口径评分…',
  save: '正在保存优化版本…',
};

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
  el.textContent = ' · 已用时 ' + Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) + 's';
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
  setSub('正在提交优化请求…');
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
    setSub(STAGE_MESSAGE[stage.key] || ('正在' + stage.label + '…'));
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
    setSub('AI 正在生成… 已生成 ' + chars + ' 字');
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
    + '<div class="optbig">正在按「' + esc(jobTitle) + '」改写简历…</div>'
    + '<div class="optsub"><span id="optSub">正在提交优化请求…</span>'
    + '<span class="optelapsed" id="optElapsed"></span></div>'
    + '<div class="optbar" id="optBar" role="progressbar" aria-label="ATS 优化进度" '
    + 'aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="optFill"></i></div>'
    + '<ul class="optsteps">' + OPT_STAGES.map((stage, i) => (
      '<li class="ostep" id="os' + i + '"><span class="ok">✓</span><span>' + stage.label + '</span></li>'
    )).join('') + '</ul>'
    + '<div class="ractions"><button type="button" class="btn-ghost" data-ats-cancel>取消优化</button></div></div>';
}
