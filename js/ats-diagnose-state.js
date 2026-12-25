/* ==================================================== ATS 诊断状态
   唯一持有「当前目标（简历 + 岗位 / 外部 JD）」「诊断响应」「优先覆盖关键词」三份数据。
   诊断零 LLM、零积分、可复现（契约：docs/ats-diagnose-contract.md §1），所以可以放心
   在切目标、切简历时重跑；请求带序号，晚到的旧响应直接丢弃，不会覆盖新目标的诊断结果。 */
import { state, hooks, lsGet, lsSet } from './state.js';
import { markJobOffline } from './queue.js';
import { t, getLocale, onLocaleChange } from './i18n-mod.js';

const K_TARGET = 'lrx_app_atstarget';
const MAX_JD = 20000;

function normalizeTarget(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {
    resumeId: raw.resumeId ? String(raw.resumeId) : '',
    jobId: Number(raw.jobId) || 0,
    targetPosition: String(raw.targetPosition || ''),
    targetCompany: String(raw.targetCompany || ''),
    targetRegion: String(raw.targetRegion || ''),
    jdContent: String(raw.jdContent || '').slice(0, MAX_JD),
  };
  const hasSomething = out.resumeId || out.jobId || out.targetPosition;
  return hasSomething ? out : null;
}

const D = {
  target: normalizeTarget(lsGet(K_TARGET, null)),
  data: null,
  dataLocale: null,
  error: null,
  loading: false,
  seq: 0,
  focus: [],
};

export function getTarget() {
  return D.target ? Object.assign({}, D.target) : null;
}

export function getDiagnose() {
  return D.data;
}

export function getDiagnoseError() {
  return D.error;
}

export function isDiagnosing() {
  return D.loading;
}

export function isDiagnoseLocaleStale() {
  return Boolean(D.data && D.dataLocale && D.dataLocale !== getLocale());
}

export function getFocusKeywords() {
  return D.focus.slice();
}

export function hasFocus(name) {
  return D.focus.indexOf(String(name || '')) > -1;
}

export function toggleFocus(name, options) {
  const key = String(name || '').trim();
  if (!key) return;
  const at = D.focus.indexOf(key);
  if (at > -1) D.focus.splice(at, 1);
  else D.focus.push(key);
  /* 诊断台可以用 silent + 局部 DOM 更新来切关键词，避免整块面板重绘后丢掉键盘焦点。 */
  if (!options || !options.silent) notify();
}

export function clearFocus() {
  if (!D.focus.length) return;
  D.focus = [];
  notify();
}

/* 切换目标：jobId 变了就清空关键词选择（那是上一个 JD 的缺口）；resumeId 变了同理。 */
export function setTarget(patch) {
  const next = normalizeTarget(Object.assign({}, D.target || {}, patch || {}));
  const changed = JSON.stringify(next) !== JSON.stringify(D.target);
  D.target = next;
  if (!changed) {
    notify();
    return getTarget();
  }
  D.focus = [];
  D.data = null;
  D.dataLocale = null;
  D.error = null;
  try { lsSet(K_TARGET, next); } catch (e) {}
  requestDiagnose();
  return getTarget();
}

export function setTargetResume(resumeId) {
  return setTarget({ resumeId: resumeId ? String(resumeId) : '' });
}

export function clearTarget() {
  D.seq++;
  D.target = null;
  D.data = null;
  D.dataLocale = null;
  D.error = null;
  D.loading = false;
  D.focus = [];
  try { lsSet(K_TARGET, null); } catch (e) {}
  notify();
}

export function invalidateDeletedResume(deletedId, remainingCount) {
  const idStr = String(deletedId || '');
  const noResumesLeft = Number(remainingCount) <= 0;
  const hitCurrent = Boolean(D.target && D.target.resumeId && (!idStr || String(D.target.resumeId) === idStr));
  if (noResumesLeft) {
    clearTarget();
    return;
  }
  if (!hitCurrent && !D.data) return;
  D.seq++;
  D.data = null;
  D.dataLocale = null;
  D.error = null;
  D.loading = false;
  D.focus = [];
  if (hitCurrent && D.target) {
    D.target = normalizeTarget(Object.assign({}, D.target, { resumeId: '' }));
    try { lsSet(K_TARGET, D.target); } catch (e) {}
  }
  notify();
}

export function syncTargetWithResumes(confirmedList) {
  const list = Array.isArray(confirmedList) ? confirmedList : [];
  if (!list.length) {
    const hadStale = Boolean((D.target && D.target.resumeId) || D.data || D.error || D.loading);
    if (!hadStale) return;
    D.seq++;
    D.data = null;
    D.dataLocale = null;
    D.error = null;
    D.loading = false;
    D.focus = [];
    if (D.target && D.target.resumeId) {
      D.target = normalizeTarget(Object.assign({}, D.target, { resumeId: '' }));
      try { lsSet(K_TARGET, D.target); } catch (e) {}
    }
    return;
  }
  if (D.target && D.target.resumeId && !list.some((it) => it && String(it.realId) === String(D.target.resumeId))) {
    D.seq++;
    D.data = null;
    D.dataLocale = null;
    D.error = null;
    D.loading = false;
    D.focus = [];
    D.target = normalizeTarget(Object.assign({}, D.target, { resumeId: String(list[0].realId) }));
    try { lsSet(K_TARGET, D.target); } catch (e) {}
  }
}

export function refreshDiagnose() {
  requestDiagnose();
}

/* 发起优化的请求体：诊断用的同一份目标 + 用户点选的优先覆盖关键词。 */
export function optimizePayload() {
  const target = D.target;
  if (!target || !target.resumeId) return null;
  const payload = { resumeId: Number(target.resumeId) };
  if (target.jobId) payload.jobId = Number(target.jobId);
  if (target.targetPosition) payload.targetPosition = target.targetPosition;
  if (target.targetCompany) payload.targetCompany = target.targetCompany;
  if (target.targetRegion) payload.targetRegion = target.targetRegion;
  if (target.jdContent) payload.jdContent = target.jdContent;
  if (D.focus.length) payload.focusKeywords = D.focus.slice();
  return payload;
}

function diagnosePayload(target) {
  const payload = { resumeId: Number(target.resumeId) };
  if (target.jobId) payload.jobId = Number(target.jobId);
  if (target.targetPosition) payload.targetPosition = target.targetPosition;
  if (target.targetCompany) payload.targetCompany = target.targetCompany;
  if (target.targetRegion) payload.targetRegion = target.targetRegion;
  if (target.jdContent) payload.jdContent = target.jdContent;
  return payload;
}

function requestDiagnose() {
  const target = D.target;
  if (!target || !target.resumeId) {
    D.seq++;
    D.loading = false;
    D.data = null;
    D.dataLocale = null;
    D.error = null;
    notify();
    return;
  }
  if (!window.LXR || typeof window.LXR.diagnoseAts !== 'function') {
    D.seq++;
    D.loading = false;
    D.data = null;
    D.dataLocale = null;
    D.error = { message: t('ats.diag.apiUnavailable'), i18nKey: 'ats.diag.apiUnavailable', offline: true };
    notify();
    return;
  }
  const seq = ++D.seq;
  const reqLocale = getLocale();
  D.loading = true;
  D.error = null;
  notify();
  window.LXR.diagnoseAts(diagnosePayload(target)).then((data) => {
    if (seq !== D.seq) return;
    D.loading = false;
    if (data && typeof data === 'object' && data.score) {
      D.data = data;
      D.dataLocale = reqLocale;
      D.error = null;
    } else {
      D.data = null;
      D.dataLocale = null;
      D.error = { message: t('ats.diag.invalidContract'), i18nKey: 'ats.diag.invalidContract' };
    }
    notify();
  }).catch((error) => {
    if (seq !== D.seq) return;
    D.loading = false;
    D.data = null;
    D.dataLocale = null;
    D.error = error || { message: t('ats.diag.failed'), i18nKey: 'ats.diag.failed' };
    if (error && (error.status === 404 || error.status === 410) && target && Number(target.jobId) > 0) {
      const k = (target.targetCompany && target.targetPosition) ? (target.targetCompany + '|' + target.targetPosition) : '';
      markJobOffline(k, Number(target.jobId));
    }
    notify();
  });
}

onLocaleChange(() => {
  const nextLocale = getLocale();
  if (D.dataLocale === nextLocale && !D.error) return;
  if (!D.target || !D.target.resumeId) {
    D.data = null;
    D.dataLocale = null;
    return;
  }
  if (state.view === 'diag') {
    // 诊断接口零 LLM、零积分、毫秒级；保留当前画面不闪白骨架，原地静默刷新为新语言文案。
    requestDiagnose();
  } else {
    // 当前在其他页面时先清空旧语种缓存，下次切回诊断工作台自动按新语种拉取。
    D.seq++;
    D.data = null;
    D.dataLocale = null;
    D.error = null;
    D.loading = false;
  }
});

function notify() {
  if (typeof hooks.renderAtsDiag === 'function') hooks.renderAtsDiag();
}
