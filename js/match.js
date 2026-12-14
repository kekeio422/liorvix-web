// AI Match orchestration: SSE match run, cancellation, queue/favorite actions, and lazy explain backfill.
import { confirmedResumeId, hooks } from './state.js';
import { $, toast } from './ui.js';
import { toggleSaved, addQueue, renderQueue } from './queue.js';
import {
  MATCH, MATCH_LIMITS, matchConfirmedItem, matchDefaultFilters, renderMatchFilters,
  matchGateHTML, matchSetupHTML, matchProgressHTML, renderMatchBalance,
  syncMatchControls, paintMatchProgress, matchResultById, registerMatchCard,
  registerMatchCards, renderMatchResults, matchErrorInfo, paintMatchNotice,
} from './match-render.js';

export { renderMatchBalance };

export function toggleMatchFilter(field, value) {
  const f = MATCH.filters; if (!f) return;
  const flip = (arr) => { const at = arr.indexOf(value); if (at > -1) arr.splice(at, 1); else arr.push(value); };
  if (field === 'region') flip(f.regions);
  else if (field === 'direction') flip(f.directions);
  else if (field === 'jobType') flip(f.jobTypes);
  else if (field === 'sponsorship') f.sponsorship = f.sponsorship === value ? '' : value;
  renderMatchFilters();
}

export function toggleMatchBreakdown(id) {
  const mbid = String(id);
  MATCH.open[mbid] = !MATCH.open[mbid];
  renderMatchResults();
}

export function setMatchLimit(val) {
  MATCH.filters = MATCH.filters || matchDefaultFilters();
  const n = Number(val);
  MATCH.filters.reportLimit = MATCH_LIMITS.indexOf(n) > -1 ? n : 8;
}

function restoreMatchIfNeeded(resumeId) {
  const rid = String(resumeId || '');
  if (!rid || MATCH.running || MATCH.restoreInflight) return;
  if (MATCH.restoredFor === rid || MATCH.matches.length > 0) return;
  if (!window.LXR || typeof window.LXR.restoreMatchHistory !== 'function') return;

  MATCH.restoreInflight = true;
  MATCH.restoredFor = rid;
  renderMatchResults();
  window.LXR.restoreMatchHistory(rid).then((data) => {
    MATCH.restoreInflight = false;
    if (String(MATCH.forResume) !== rid) return;
    if (data && data.restored && Array.isArray(data.matches) && data.matches.length > 0) {
      MATCH.matches = data.matches.slice();
      MATCH.meta = { match_summary: data.match_summary || null, restored: false };
      MATCH.restored = true;
      MATCH.done = true;
      MATCH.stale = false;
      MATCH.stage = 'complete';
      registerMatchCards();
    }
    paintMatchProgress();
    paintMatchNotice();
    renderMatchResults();
  }).catch(() => {
    MATCH.restoreInflight = false;
    renderMatchResults();
  });
}

export function renderMatch() {
  const body = $('#matchBody'); if (!body) return;
  renderMatchBalance();
  if (!matchConfirmedItem()) { body.innerHTML = matchGateHTML(); return; }
  const item = matchConfirmedItem();
  const rid = String(item.realId);
  if (MATCH.forResume !== rid) {
    MATCH.forResume = rid;
    MATCH.filters = matchDefaultFilters();
    MATCH.matches = [];
    MATCH.meta = null;
    MATCH.error = null;
    MATCH.done = false;
    MATCH.stage = '';
    MATCH.restored = false;
    MATCH.restoreInflight = false;
    MATCH.restoredFor = '';
    MATCH.selectedIds = new Set();
    MATCH.feedbackByJob = {};
    if (MATCH.explainAbort) { try { MATCH.explainAbort.abort(); } catch (e) {} }
    MATCH.explainInflight = false;
    MATCH.explainAbort = null;
    MATCH.explainError = '';
  }
  if (!MATCH.filters) MATCH.filters = matchDefaultFilters();
  body.innerHTML = matchSetupHTML(item)
    + matchProgressHTML()
    + '<div class="mnotice" id="matchNotice" hidden></div>'
    + '<div class="mresults" id="matchResults"></div>';
  renderMatchFilters();
  syncMatchControls();
  paintMatchProgress();
  paintMatchNotice();
  renderMatchResults();
  restoreMatchIfNeeded(rid);
}

function upsertMatch(match) {
  if (!match || !match.job_id) return;
  const id = String(match.job_id);
  let hit = false;
  for (let i = 0; i < MATCH.matches.length; i++) {
    if (String(MATCH.matches[i].job_id) === id) { MATCH.matches[i] = match; hit = true; break; }
  }
  if (!hit) MATCH.matches.push(match);
  registerMatchCard(match);
}

function finishMatch(error, renderBalanceSoon) {
  MATCH.running = false;
  MATCH.abort = null;
  if (error && error.name === 'AbortError') {
    MATCH.cancelled = true;
    toast('已取消匹配，已出的结果保留');
  } else if (error) {
    const info = matchErrorInfo(error);
    MATCH.error = info;
    if (info.kind === 'throttle') {
      const wait = Math.max(1, Number(info.retryAfter) || 30);
      MATCH.cooldownUntil = Date.now() + wait * 1000;
      clearTimeout(MATCH.cooldownTimer);
      MATCH.cooldownTimer = setTimeout(() => {
        MATCH.cooldownUntil = 0;
        syncMatchControls();
      }, wait * 1000);
    }
    if (info.kind === 'credits' || info.kind === 'auth') renderBalanceSoon();
  }
  MATCH.stale = false;
  syncMatchControls();
  paintMatchProgress();
  paintMatchNotice();
  renderMatchResults();
}

export function startMatch(extraOpts) {
  if (MATCH.running || Date.now() < MATCH.cooldownUntil) return;
  const resumeId = confirmedResumeId();
  if (!resumeId) {
    MATCH.error = { kind: 'profile', title: '简历画像还没确认', message: '服务端只给已确认画像的简历打分。' };
    paintMatchNotice();
    return;
  }
  if (!window.LXR || typeof window.LXR.matchJobs !== 'function') { toast('当前环境拿不到匹配接口'); return; }
  const f = MATCH.filters || matchDefaultFilters();
  MATCH.filters = f;
  const payload = {
    resumeId, regions: f.regions.slice(), directions: f.directions.slice(),
    jobTypes: f.jobTypes.slice(), locale: 'zh', stream: true, reportLimit: f.reportLimit,
  };
  if (f.sponsorship) payload.sponsorship = f.sponsorship;
  if (extraOpts && Array.isArray(extraOpts.jobIds) && extraOpts.jobIds.length) {
    payload.jobIds = extraOpts.jobIds;
  }
  if (extraOpts && extraOpts.refresh) payload.refresh = true;
  MATCH.running = true;
  MATCH.cancelled = false;
  MATCH.restored = false;
  MATCH.error = null;
  MATCH.meta = null;
  MATCH.done = false;
  MATCH.stale = true;
  MATCH.stage = '';
  MATCH.stageCurrent = 0;
  MATCH.stageTotal = 0;
  MATCH.abort = (typeof AbortController === 'function') ? new AbortController() : null;
  if (MATCH.explainAbort) { try { MATCH.explainAbort.abort(); } catch (e) {} }
  MATCH.explainInflight = false;
  MATCH.explainAbort = null;
  MATCH.explainError = '';
  syncMatchControls();
  paintMatchNotice();
  paintMatchProgress();
  renderMatchResults();
  const renderBalanceSoon = () => {
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') {
      window.LXR.refreshCredits().then(renderMatchBalance).catch(() => {});
    }
  };
  window.LXR.matchJobs(payload, (ev) => {
    if (!ev || !ev.type) return;
    if (ev.type === 'stage') {
      MATCH.stage = ev.stage || '';
      MATCH.stageCurrent = Number(ev.current) || 0;
      MATCH.stageTotal = Number(ev.total) || 0;
      paintMatchProgress();
      return;
    }
    if (ev.type === 'ranked') {
      MATCH.matches = Array.isArray(ev.matches) ? ev.matches.slice() : [];
      MATCH.stale = false;
      registerMatchCards();
      renderMatchResults();
      paintMatchProgress();
      return;
    }
    if (ev.type === 'explanation') {
      upsertMatch(ev.match);
      MATCH.stale = false;
      renderMatchResults();
      paintMatchProgress();
      return;
    }
    if (ev.type === 'done') {
      if (ev.payload && Array.isArray(ev.payload.matches)) MATCH.matches = ev.payload.matches.slice();
      MATCH.meta = ev.payload || {};
      MATCH.stale = false;
      MATCH.done = true;
      MATCH.stage = 'complete';
      registerMatchCards();
      renderMatchResults();
      paintMatchProgress();
      paintMatchNotice();
      renderBalanceSoon();
      return;
    }
    if (ev.type === 'error') {
      MATCH.error = { kind: 'sse', title: '匹配中断', message: String(ev.error || 'AI 匹配失败') };
      paintMatchNotice();
    }
  }, MATCH.abort ? { signal: MATCH.abort.signal } : {}).then(() => {
    finishMatch(null, renderBalanceSoon);
  }).catch((error) => {
    finishMatch(error, renderBalanceSoon);
  });
}

export function cancelMatch() {
  if (!MATCH.running || !MATCH.abort) return;
  try { MATCH.abort.abort(); } catch (e) {}
}

export function matchToggleSave(btn) {
  const id = btn.dataset.mfav, k = btn.dataset.mkey;
  const r = matchResultById(id);
  if (r) registerMatchCard(r);
  toggleSaved(k, () => { renderMatchResults(); }, id);
}

export function matchQueue(type, btn, openNow) {
  const id = btn.dataset.mats || btn.dataset.mmock || btn.dataset.mgoAts
    || btn.getAttribute('data-mats') || btn.getAttribute('data-mmock') || btn.getAttribute('data-mgo-ats');
  const k = btn.dataset.mkey;
  const r = matchResultById(id);
  if (!r) return;
  registerMatchCard(r);
  addQueue(type, k, 'wait', 'manual');
  renderQueue(type);
  renderMatchResults();
  if (openNow) {
    hooks.go(type);
    hooks.openRunner(type, k);
    return;
  }
  toast(type === 'ats' ? '已加入 ATS 优化队列' : '已加入 AI Mock 队列');
}

export function toggleMatchSelect(jobId) {
  const id = String(jobId || '');
  if (!id) return;
  if (MATCH.selectedIds.has(id)) {
    MATCH.selectedIds.delete(id);
  } else {
    if (MATCH.selectedIds.size >= 8) {
      toast('一次最多勾选 8 个岗位进行批量重评');
      renderMatchResults();
      return;
    }
    MATCH.selectedIds.add(id);
  }
  renderMatchResults();
}

export function clearMatchSelection() {
  MATCH.selectedIds.clear();
  renderMatchResults();
}

export function startBatchMatch() {
  const ids = Array.from(MATCH.selectedIds).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length < 2 || ids.length > 8) {
    toast('请先勾选 2–8 个岗位再发起批量重评');
    return;
  }
  MATCH.selectedIds.clear();
  startMatch({ jobIds: ids, refresh: true });
}

export function submitMatchFeedback(btn) {
  const jobId = btn && btn.dataset ? btn.dataset.mfbId : '';
  const feedback = btn && btn.dataset ? btn.dataset.mfb : '';
  const resumeId = confirmedResumeId();
  if (!resumeId || !jobId || !feedback) return;
  if (!window.LXR || typeof window.LXR.submitMatchFeedback !== 'function') {
    toast('当前环境拿不到反馈接口');
    return;
  }
  btn.disabled = true;
  window.LXR.submitMatchFeedback(resumeId, jobId, feedback).then(() => {
    MATCH.feedbackByJob[String(jobId)] = feedback;
    renderMatchResults();
    toast('反馈已记录，后续匹配会自动参考');
  }).catch((error) => {
    btn.disabled = false;
    toast((error && (error.serverMessage || error.message)) || '反馈提交失败，请重试');
  });
}

function matchPendingExplainIds(limit) {
  const ids = [];
  for (let i = 0; i < MATCH.matches.length; i++) {
    const r = MATCH.matches[i];
    if (!r || String(r.explain_status) !== 'pending') continue;
    const id = String(r.job_id);
    if (ids.indexOf(id) < 0) ids.push(id);
    if (ids.length >= limit) break;
  }
  return ids;
}

function applyMatchExplanation(row) {
  if (!row) return;
  const r = matchResultById(row.job_id);
  if (!r) return;
  if (row.match_reason) r.match_reason = String(row.match_reason);
  if (Array.isArray(row.evidence)) r.evidence = row.evidence.slice(0, 3);
  if (Array.isArray(row.key_gaps)) r.key_gaps = row.key_gaps.slice(0, 3);
  if (typeof row.suggestions === 'string' && row.suggestions) r.suggestions = row.suggestions;
  r.explain_status = row.explain_status === 'failed' ? 'failed'
    : row.explain_status === 'pending' ? 'pending' : 'ready';
}

export function explainMatchPending() {
  if (MATCH.explainInflight) return;
  if (!window.LXR || typeof window.LXR.api !== 'function') { toast('当前环境拿不到解释接口'); return; }
  const ids = matchPendingExplainIds(8);
  if (!ids.length) return;
  const resumeId = confirmedResumeId();
  if (!resumeId) { toast('先确认简历画像，再生成解释'); return; }
  MATCH.explainInflight = true;
  MATCH.explainError = '';
  MATCH.explainAbort = (typeof AbortController === 'function') ? new AbortController() : null;
  renderMatchResults();
  window.LXR.api('/api/ai/match/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumeId: Number(resumeId) || resumeId, jobIds: ids.map(Number), locale: 'zh' }),
    signal: MATCH.explainAbort ? MATCH.explainAbort.signal : undefined,
  }).then((response) => response.json()).then((data) => {
    MATCH.explainInflight = false;
    MATCH.explainAbort = null;
    const rows = data && Array.isArray(data.explanations) ? data.explanations : null;
    if (!rows || !rows.length) {
      MATCH.explainError = '解释暂时没生成出来，可以重试。';
      renderMatchResults();
      return;
    }
    rows.forEach(applyMatchExplanation);
    const left = matchPendingExplainIds(1).length > 0;
    MATCH.explainError = left ? '部分解释还没生成，可以再试一次。' : '';
    renderMatchResults();
    if (!left) toast('解释已更新');
  }).catch((error) => {
    MATCH.explainInflight = false;
    MATCH.explainAbort = null;
    if (error && error.name === 'AbortError') { renderMatchResults(); return; }
    MATCH.explainError = '解释生成失败，可以重试。';
    renderMatchResults();
  });
}
