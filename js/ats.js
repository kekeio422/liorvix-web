// ATS optimization orchestration: server rewrite → side-by-side review → save → score → export.
import {
  state, hooks, K_OPT, K_REAL_ATS, lsSet, countryLabel, realResumeId, confirmedResumeId, findJob, applyCredits,
} from './state.js';
import { $, toast } from './ui.js';
import { isDone, qItemOf, markJobDone, persist, renderQueue } from './queue.js';
import {
  applyAcceptedResume, exportAtsResume, downloadBlob, mapRealOptimization,
  verificationFlags, OPT_STEPS, optStageHTML, atsGuideHTML,
} from './ats-export.js';
import { cmpHTML, buildRunnerHead } from './ats-runner-view.js';
import { getSelectedAtsResumeId, refreshAtsHistory, closeAtsPanel } from './ats-workspace.js';
import { optimizePayload, getTarget } from './ats-diagnose-state.js';

let atsOpt = null;
let optTimer = null;
/* 最近一次「有内容」的优化版本：返回诊断台之后它还在，右栏助理卡的导出就靠它。
   （closeRunner 会把 atsOpt 置空，但已生成的采纳版本不该跟着消失。） */
let lastVersion = null;

export function getAtsOpt() { return atsOpt; }

export function getAtsVersion() {
  if (atsOpt && atsOpt.resumeData) return atsOpt;
  return lastVersion;
}

function rememberVersion() {
  if (atsOpt && atsOpt.resumeData && atsOpt.changes && atsOpt.changes.length) lastVersion = atsOpt;
}

/* 诊断卡的主 CTA：用诊断时的同一份目标 + 优先覆盖关键词发起优化。 */
export function startAtsOptimize() {
  if (atsOpt && atsOpt.abort) {
    toast('上一次优化还在进行中，请稍候');
    return false;
  }
  if (atsOpt && atsOpt.changes && atsOpt.changes.length && !atsOpt.saved) {
    toast('当前的对照结果还没保存，先保存或放弃再重新优化');
    return false;
  }
  const payload = optimizePayload();
  const t = getTarget();
  if (!payload || !t || !t.resumeId) {
    toast('先确认一份简历并选好目标岗位');
    return false;
  }
  return startCustomOpt(payload);
}

function showRunner(html) {
  const box = $('#atsRunner');
  if (!box) return;
  box.innerHTML = html;
  box.hidden = false;
  if (box.scrollIntoView) {
    try { box.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
  }
}

function animateOptReal(payload) {
  clearTimeout(optTimer);
  let i = 0;
  function tick() {
    const el = $('#os' + i); if (el) el.classList.add('on');
    i++;
    const fill = $('#optFill'); if (fill) fill.style.width = Math.round(i / OPT_STEPS.length * 100) + '%';
    if (i < OPT_STEPS.length) optTimer = setTimeout(tick, 400);
  }
  tick();
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  atsOpt.abort = ctrl;
  window.LXR.optimizeResume(payload, ctrl ? { signal: ctrl.signal } : {}).then((data) => {
    if (!atsOpt) return;
    clearTimeout(optTimer);
    const mapped = mapRealOptimization(data);
    const flags = verificationFlags(data);
    atsOpt.abort = null;
    atsOpt.realData = data;
    atsOpt.resumeData = data.resume_data || {};
    atsOpt.optimizationId = data.optimization_id;
    atsOpt.sections = mapped.sections;
    atsOpt.changes = mapped.changes;
    atsOpt.verification = data.verification || null;
    atsOpt.engine = data.engine || null;
    atsOpt.diagnosis = data.diagnosis || null;
    atsOpt.acc = {};
    mapped.changes.forEach((c) => {
      const hit = flags[String(c.serverId)];
      c.flagDetail = hit || '';
      // 契约：verification.flagged 命中的改动默认不勾选，其余默认勾选。
      atsOpt.acc[c.id] = hit ? 0 : 1;
    });
    rememberVersion();
    if (atsOpt.k) {
      state.realAts[atsOpt.k] = {
        data, sections: mapped.sections, changes: mapped.changes, acc: atsOpt.acc, saved: null,
      };
      lsSet(K_REAL_ATS, state.realAts);
      state.opt.add(atsOpt.k);
      lsSet(K_OPT, Array.from(state.opt));
      markJobDone('ats', atsOpt.k, '优化结果已保存');
      hooks.renderJobs();
    }
    showRunner(atsOpt.head + cmpHTML(atsOpt));
    const pil = $('#atsRunner .pil');
    if (pil) { pil.className = 'pil done'; pil.innerHTML = '<i></i>已优化'; }
    refreshAtsHistory();
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); }).catch(() => {});
    toast('优化完成：逐条采纳后可保存或导出');
  }).catch((error) => {
    clearTimeout(optTimer);
    if (!atsOpt) return;
    atsOpt.abort = null;
    const failedK = atsOpt.k;
    if (failedK) {
      const failedQueue = qItemOf('ats', failedK);
      if (failedQueue && failedQueue.s === 'run') { failedQueue.s = 'wait'; persist('ats'); }
    }
    if (error && error.name === 'AbortError') {
      toast('已取消本次 ATS 优化');
      closeRunner('ats');
      return;
    }
    atsOpt = { j: atsOpt.j, k: failedK, head: atsOpt.head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
    showRunner(atsOpt.head + atsGuideHTML(true, failedK ? isDone('ats', failedK) : false, failedK));
    toast((error && (error.serverMessage || error.message)) || '优化失败，请稍后重试');
  });
}

export function cancelRealOpt() {
  if (!atsOpt || !atsOpt.abort) return;
  try { atsOpt.abort.abort(); } catch (e) {}
}

export function runAtsScore() {
  if (!atsOpt || !atsOpt.optimizationId || atsOpt.scoring) return;
  if (!window.LXR || typeof window.LXR.scoreOptimization !== 'function') return;
  atsOpt.scoring = true;
  showRunner(atsOpt.head + cmpHTML(atsOpt));
  window.LXR.scoreOptimization(atsOpt.optimizationId).then((res) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    /* 评分请求发出后又改过采纳项：服务端返回的是旧保存版，不能挂到当前勾选版上。 */
    if (atsOpt.dirty) {
      showRunner(atsOpt.head + cmpHTML(atsOpt));
      return;
    }
    atsOpt.comparison = res && res.comparison ? res.comparison : null;
    if (res && res.engine) atsOpt.engine = res.engine;
    if (atsOpt.k && state.realAts[atsOpt.k]) {
      state.realAts[atsOpt.k].comparison = atsOpt.comparison;
      lsSet(K_REAL_ATS, state.realAts);
    }
    showRunner(atsOpt.head + cmpHTML(atsOpt));
    refreshAtsHistory();
    hooks.renderAtsWorkspace();
    toast('同口径评分对比已更新');
  }).catch((error) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    showRunner(atsOpt.head + cmpHTML(atsOpt));
    toast((error && (error.serverMessage || error.message)) || '评分对比失败，请重试');
  });
}

export function exportCurrentAts(kind) {
  const st = getAtsVersion();
  if (!st || !st.resumeData) { toast('当前没有可导出的简历版本'); return; }
  const finalData = applyAcceptedResume(st.resumeData, st.changes, st.acc);
  const title = [st.j && st.j.c, st.j && st.j.title].filter(Boolean).join('-') || 'ATS-Resume';
  if (kind === 'docx') {
    if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') {
      toast('导出接口不可用，请稍后重试');
      return;
    }
    window.LXR.exportOptimization({
      optimizationId: st.optimizationId || undefined,
      format: 'docx',
      resumeData: finalData,
      fileName: title,
    }).then((res) => {
      if (!res || !res.blob) { toast('导出接口没有返回文件'); return; }
      downloadBlob(res.blob, res.fileName || (title + '.docx'));
      toast('已导出 Word 简历（ATS 可解析）');
    }).catch((error) => {
      toast((error && (error.serverMessage || error.message)) || '导出失败，请重试');
    });
    return;
  }
  exportAtsResume(kind, finalData, title);
}

export function startCustomOpt(payload) {
  if (!payload || !payload.resumeId) { toast('请先确认一份简历'); return false; }
  if (atsOpt && atsOpt.abort) {
    toast('上一次优化还在进行中，请稍候');
    return false;
  }
  const j = {
    id: payload.jobId || 0,
    c: payload.targetCompany || '自定义目标',
    i: String(payload.targetCompany || payload.targetPosition || 'A').trim().charAt(0).toUpperCase() || 'A',
    title: payload.targetPosition || '目标岗位',
    city: payload.targetRegion || '—',
    level: 'ATS 专项',
    payText: '',
  };
  const head = buildRunnerHead(j, '优化中', false);
  atsOpt = { j, k: '', head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false };
  showRunner(head + optStageHTML(j.title));
  closeAtsPanel();
  animateOptReal(payload);
  return true;
}

export function openHistoryOpt(record) {
  if (!record || !record.id) return;
  const j = {
    id: record.job_id || 0,
    c: record.target_company || '自定义目标',
    i: String(record.target_company || record.target_position || 'A').trim().charAt(0).toUpperCase() || 'A',
    title: record.target_position || '目标岗位',
    city: record.target_region || '—',
    level: '历史版本 #' + record.id,
    payText: '',
  };
  const resumeData = record.reviewed_content || record.optimized_content || {};
  const mapped = mapRealOptimization({
    original_data: record.original_data || {},
    resume_data: resumeData,
    change_items: Array.isArray(record.change_items) ? record.change_items : [],
  });
  const flags = verificationFlags(record);
  const acc = {};
  mapped.changes.forEach((c) => {
    const hit = flags[String(c.serverId)];
    if (hit) c.flagDetail = hit;
    acc[c.id] = c.status === 'skipped' ? 0 : 1;
  });
  const head = buildRunnerHead(j, '历史版本', true);
  atsOpt = {
    j, k: '', head, real: true,
    realData: record, resumeData, optimizationId: record.id,
    sections: mapped.sections, changes: mapped.changes, acc,
    saved: { real: true, name: '优化版本 #' + record.id },
    comparison: record.score_comparison || null, scoring: false,
    verification: record.verification || null, engine: record.engine || null,
  };
  rememberVersion();
  showRunner(head + cmpHTML(atsOpt));
  closeAtsPanel();
}

function renderAts(j, k, head) {
  const stored = state.realAts[k];
  if (stored && stored.data) {
    atsOpt = {
      j, k, head, real: true,
      realData: stored.data, resumeData: stored.data.resume_data, optimizationId: stored.data.optimization_id,
      sections: stored.sections || [], changes: stored.changes || [], acc: stored.acc || {}, saved: stored.saved || null,
      comparison: stored.comparison || null, scoring: false,
      verification: stored.data.verification || null, engine: stored.data.engine || null,
    };
    showRunner(head + cmpHTML(atsOpt));
    return;
  }
  const resumeId = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  if (resumeId && window.LXR && window.LXR.optimizeResume && !isDone('ats', k)) {
    atsOpt = { j, k, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false };
    showRunner(head + optStageHTML(j.title));
    animateOptReal({
      resumeId: Number(resumeId),
      jobId: Number(j.id),
      targetCompany: j.c,
      targetPosition: j.title,
      targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
    });
    return;
  }
  atsOpt = { j, k, head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
  showRunner(head + atsGuideHTML(!!resumeId, isDone('ats', k), k));
}

export function startOpt(k) {
  if (state.offJobs.has(k)) { toast('该岗位已下线，不能再做 ATS 优化'); return false; }
  const rid = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  if (!(rid && window.LXR && window.LXR.optimizeResume)) {
    hooks.go('ats'); openRunner('ats', k);
    toast('先上传并确认一份简历，再做 ATS 优化');
    return false;
  }
  let q = qItemOf('ats', k);
  if (!q) { q = { k, s: 'run', t: Date.now() }; state.que.ats.push(q); }
  else if (q.s !== 'done') { q.s = 'run'; }
  persist('ats'); hooks.renderJobs();
  hooks.go('ats'); openRunner('ats', k);
  return true;
}

export function saveRealOpt() {
  if (!atsOpt || !atsOpt.real || !atsOpt.optimizationId) { toast('没有可保存的优化版本'); return; }
  const items = atsOpt.changes.map((c) => ({
    id: c.serverId, section: c.section, title: c.title || c.label,
    before: c.before, after: c.after, rationale: c.rationale || '',
    evidence: c.evidence || '', jd_keywords: c.jdKeywords || [],
    status: atsOpt.acc[c.id] ? 'accepted' : 'skipped',
  }));
  const reviewData = applyAcceptedResume(atsOpt.resumeData, atsOpt.changes, atsOpt.acc);
  window.LXR.saveOptimization(atsOpt.optimizationId, reviewData, items).then(() => {
    atsOpt.saved = { auto: true, real: true, name: '优化版本 #' + atsOpt.optimizationId, folder: '', id: null };
    atsOpt.dirty = false;
    if (atsOpt.k && state.realAts[atsOpt.k]) {
      state.realAts[atsOpt.k].saved = atsOpt.saved;
      state.realAts[atsOpt.k].acc = atsOpt.acc;
      lsSet(K_REAL_ATS, state.realAts);
    }
    showRunner(atsOpt.head + cmpHTML(atsOpt));
    refreshAtsHistory();
    hooks.renderAtsWorkspace();
    toast('已保存这次优化');
    /* 评分接口是引擎快照重评（零积分）；保存后自动跑一次，用户不用再点。 */
    if (!atsOpt.comparison) runAtsScore();
  }).catch((error) => {
    toast((error && (error.serverMessage || error.message)) || '保存失败，请重试');
  });
}

export function toggleChange(id) {
  if (!atsOpt) return;
  atsOpt.acc[id] = atsOpt.acc[id] ? 0 : 1;
  if (atsOpt.saved) atsOpt.dirty = true;
  /* 当前采纳版已经变了，旧对比分不再对应当前勾选状态；保存后会自动重评。 */
  if (atsOpt.comparison) atsOpt.comparison = null;
  showRunner(atsOpt.head + cmpHTML(atsOpt));
  hooks.renderJobs();
}

export function openRunner(type, k) {
  state.runCtx[type] = k;
  const j = findJob(k);
  if (!j) return;
  const head = buildRunnerHead(j, isDone(type, k) ? (type === 'ats' ? '已优化' : '已完成') : '待开始', isDone(type, k));
  if (type === 'ats') {
    closeAtsPanel();
    renderAts(j, k, head);
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = true;
    hooks.renderMockEntry(j, head);
    const box = $('#mockRunner'); if (box) box.hidden = false;
    const listBox = $('#mockBox'); if (listBox) listBox.hidden = true;
  }
}

export function closeRunner(type) {
  state.runCtx[type] = null;
  if (type === 'ats') {
    if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
    atsOpt = null;
    clearTimeout(optTimer);
    const runner = $('#atsRunner'); if (runner) runner.hidden = true;
    hooks.renderAtsWorkspace();
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = false;
    const runner = $('#mockRunner'); if (runner) runner.hidden = true;
    const box = $('#mockBox'); if (box) box.hidden = false;
  }
  renderQueue(type);
}
