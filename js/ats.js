// ATS optimization orchestration: server rewrite → side-by-side review → save → score → export.
import {
  state, hooks, K_OPT, K_REAL_ATS, lsSet, countryLabel, realResumeId, confirmedResumeId, findJob, jobKey, applyCredits, lookupCompanyLogo,
} from './state.js';
import { $, toast, wireTileLogos } from './ui.js';
import { isDone, qItemOf, markJobDone, persist, renderQueue, addQueue, enqueueAtsOptimizedToMock } from './queue.js';
import {
  applyAcceptedResume, exportAtsResume, downloadBlob, mapRealOptimization,
  verificationFlags, atsGuideHTML,
} from './ats-export.js';
import {
  optStageHTML, resetOptProgress, applyOptEvent, finishOptProgress, stopOptProgress,
} from './ats-progress.js';
import { cmpHTML, buildRunnerHead } from './ats-runner-view.js';
import {
  getSelectedAtsResumeId, refreshAtsHistory, closeAtsPanel, getAtsHistoryState,
} from './ats-workspace.js';
import { optimizePayload, getTarget } from './ats-diagnose-state.js';
import { getAtsDetailJobKey, openAtsDetailForJob } from './ats-dashboard.js';

let atsOpt = null;
/* 最近一次「有内容」的优化版本：返回诊断台之后它还在，右栏助理卡的导出就靠它。
   （closeRunner 会把 atsOpt 置空，但已生成的采纳版本不该跟着消失。） */
let lastVersion = null;

function resumeNameOf(resumeId) {
  const hit = ((window.LXR && window.LXR.resumeItems) || []).find((it) => String(it.realId) === String(resumeId));
  return hit ? String(hit.name || hit.fileName || '') : '';
}

export function getAtsOpt() { return atsOpt; }
export function getAtsVersion() { return (atsOpt && atsOpt.resumeData) ? atsOpt : lastVersion; }
function rememberVersion() { if (atsOpt && atsOpt.resumeData && atsOpt.changes && atsOpt.changes.length) lastVersion = atsOpt; }

function normText(v) { return String(v || '').trim().toLowerCase(); }

export function jobKeyForId(jobId) {
  const nid = Number(jobId);
  if (!nid) return '';
  const hit = (state.jobs || []).find((j) => j && Number(j.id) === nid);
  return hit ? jobKey(hit) : '';
}

function resolveOptJobKey(jobId, company, position, region) {
  const fromList = jobKeyForId(jobId);
  if (fromList) return fromList;
  const nid = Number(jobId);
  const co = String(company || '').trim();
  const pos = String(position || '').trim();
  if (co && pos) {
    const k = jobKey({ c: co, title: pos });
    if (Number.isFinite(nid) && nid > 0) {
      if (window.LXR && window.LXR.idByKey && !window.LXR.idByKey.get(k)) {
        window.LXR.idByKey.set(k, String(nid));
      }
      if (!state.matchCards[k]) {
        state.matchCards[k] = makeTargetJob(String(nid), co, pos, region || '', '');
      }
    }
    return k;
  }
  return (Number.isFinite(nid) && nid > 0) ? String(nid) : '';
}

function formatScoreSummary(before, after) {
  const b = Number(before);
  const a = Number(after);
  if (Number.isFinite(b) && Number.isFinite(a)) {
    const diff = a - b;
    const tag = diff > 0 ? ' (+' + diff + ')' : diff < 0 ? ' (' + diff + ')' : ' (持平)';
    return '已保存 · ' + b + ' → ' + a + ' 分' + tag;
  }
  if (Number.isFinite(a)) return '已保存 · 优化版 ' + a + ' 分';
  return '已保存优化版';
}

function matchTargetIdentity(target, candidate) {
  if (!target || !candidate) return false;
  const tRid = String(target.resumeId || '');
  const cRid = String(candidate.resumeId || '');
  if (tRid && cRid && tRid !== cRid) return false;
  const tJob = Number(target.jobId) || 0;
  const cJob = Number(candidate.jobId) || 0;
  if (tJob && cJob) return tJob === cJob;
  if (tJob || cJob) return false;
  const tPos = normText(target.targetPosition);
  const cPos = normText(candidate.targetPosition);
  if (!tPos || !cPos || tPos !== cPos) return false;
  const tCo = normText(target.targetCompany);
  const cCo = normText(candidate.targetCompany);
  return !tCo || !cCo || tCo === cCo;
}

function extractScores(obj) {
  const cmp = obj && (obj.comparison || obj.score_comparison);
  const bCmp = cmp && cmp.original && Number(cmp.original.match_score);
  const aCmp = cmp && cmp.optimized && Number(cmp.optimized.match_score);
  if (Number.isFinite(bCmp) && Number.isFinite(aCmp)) return { beforeScore: bCmp, afterScore: aCmp, comparison: cmp };
  const bNum = Number(obj && (obj.originalScore ?? obj.original_score ?? obj.diagnosis?.before?.score?.overall));
  const aNum = Number(obj && (obj.optimizedScore ?? obj.optimized_score ?? obj.diagnosis?.after?.score?.overall));
  return {
    beforeScore: Number.isFinite(bNum) ? bNum : null,
    afterScore: Number.isFinite(aNum) ? aNum : null,
    comparison: cmp || null,
  };
}

export function getSavedOptForTarget(target) {
  if (!target || !target.resumeId) return null;
  if (lastVersion && lastVersion.saved && !lastVersion.dirty) {
    const j = lastVersion.j || {};
    const ok = matchTargetIdentity(target, {
      resumeId: lastVersion.resumeId,
      jobId: j.id,
      targetPosition: j.title,
      targetCompany: j.c,
    });
    if (ok) {
      const sc = extractScores(lastVersion);
      return {
        optimizationId: lastVersion.optimizationId,
        beforeScore: sc.beforeScore,
        afterScore: sc.afterScore,
        comparison: sc.comparison,
        k: lastVersion.k || jobKeyForId(j.id),
        jobId: Number(j.id) || 0,
        fromMemory: true,
        st: lastVersion,
      };
    }
  }
  const hist = getAtsHistoryState();
  const items = Array.isArray(hist && hist.items) ? hist.items : [];
  const rec = items.find((item) => item && matchTargetIdentity(target, {
    resumeId: item.resume_id,
    jobId: item.job_id,
    targetPosition: item.target_position,
    targetCompany: item.target_company,
  }));
  if (rec) {
    const sc = extractScores(rec);
    return {
      optimizationId: rec.id,
      beforeScore: sc.beforeScore,
      afterScore: sc.afterScore,
      comparison: sc.comparison,
      k: resolveOptJobKey(rec.job_id, rec.target_company, rec.target_position, rec.target_region),
      jobId: Number(rec.job_id) || 0,
      fromMemory: false,
      record: rec,
    };
  }
  return null;
}

export function openSavedOptForTarget(target) {
  const hit = getSavedOptForTarget(target);
  if (!hit) return false;
  if (hit.fromMemory && hit.st) {
    atsOpt = hit.st;
    if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
    showRunner(cmpHTML(atsOpt));
    closeAtsPanel();
    return true;
  }
  if (hit.record) {
    openHistoryOpt(hit.record);
    return true;
  }
  return false;
}

export function startAtsOptimize() {
  if (atsOpt && atsOpt.abort) { toast('上一次优化还在进行中，请稍候'); return false; }
  if (atsOpt && atsOpt.changes && atsOpt.changes.length && !atsOpt.saved) {
    toast('当前的对照结果还没保存，先保存或放弃再重新优化');
    return false;
  }
  const payload = optimizePayload();
  const t = getTarget();
  if (!payload || !t || !t.resumeId) { toast('先确认一份简历并选好目标岗位'); return false; }
  return startCustomOpt(payload);
}

function setRunnerFocus(active) {
  const view = $('#v-ats');
  if (view) view.classList.toggle('is-runner', Boolean(active));
}

function showRunner(html, scroll) {
  const box = $('#atsRunner');
  if (!box) return;
  setRunnerFocus(true);
  box.innerHTML = html;
  box.hidden = false;
  box.classList.toggle('atsx-shell', html.indexOf('class="atsx"') > -1);
  wireTileLogos(box);
  if (scroll !== false) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {} }
}

function animateOptReal(payload) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  atsOpt.abort = ctrl;
  const opts = ctrl ? { signal: ctrl.signal } : {};
  /* 服务端 stage/progress 事件一到就推进界面；旧 JSON 回退时不会触发这些事件。 */
  opts.onEvent = (event) => { if (atsOpt) applyOptEvent(event); };
  window.LXR.optimizeResume(payload, opts).then((data) => {
    if (!atsOpt) { stopOptProgress(); return; }
    finishOptProgress();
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
    const doneKey = atsOpt.k || jobKeyForId(atsOpt.j && atsOpt.j.id)
      || (atsOpt.j && Number(atsOpt.j.id) > 0 && atsOpt.j.c && atsOpt.j.title ? jobKey(atsOpt.j) : '');
    if (doneKey && !atsOpt.k) atsOpt.k = doneKey;
    let addedToMock = false;
    if (doneKey) {
      state.realAts[doneKey] = { data, sections: mapped.sections, changes: mapped.changes, acc: atsOpt.acc, saved: null };
      lsSet(K_REAL_ATS, state.realAts);
      state.opt.add(doneKey); lsSet(K_OPT, Array.from(state.opt));
      markJobDone('ats', doneKey, '待确认保存');
      addedToMock = enqueueAtsOptimizedToMock(doneKey, atsOpt.j);
      renderQueue('mock');
      hooks.renderJobs();
    }
    showRunner(cmpHTML(atsOpt));
    const pil = $('#atsRunner .pil');
    if (pil) { pil.className = 'pil run'; pil.innerHTML = '<i></i>待确认'; }
    refreshAtsHistory();
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); }).catch(() => {});
    toast(addedToMock
      ? '已生成改写建议，并自动加入 AI Mock 待模拟列表；核对勾选后点击「保存优化」完成定稿'
      : '已生成改写建议：核对勾选后点击底部「保存优化」完成定稿并更新评分');
  }).catch((error) => {
    stopOptProgress();
    if (!atsOpt) return;
    atsOpt.abort = null;
    const failedK = atsOpt.k;
    if (failedK) {
      const failedQueue = qItemOf('ats', failedK);
      if (failedQueue && failedQueue.s === 'run') { failedQueue.s = 'wait'; persist('ats'); }
    }
    if (error && error.name === 'AbortError') { toast('已取消本次 ATS 优化'); closeRunner('ats'); return; }
    atsOpt = { j: atsOpt.j, k: failedK, head: atsOpt.head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
    showRunner(atsOpt.head + atsGuideHTML(true, failedK ? isDone('ats', failedK) : false, failedK));
    toast((error && (error.serverMessage || error.message)) || '优化失败，请稍后重试');
  });
}

export function cancelRealOpt() {
  if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
}

export function runAtsScore(fromSave) {
  if (!atsOpt || !atsOpt.optimizationId || atsOpt.scoring || !window.LXR || typeof window.LXR.scoreOptimization !== 'function') return;
  atsOpt.scoring = true;
  showRunner(cmpHTML(atsOpt), false);
  window.LXR.scoreOptimization(atsOpt.optimizationId).then((res) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    if (atsOpt.dirty) { showRunner(cmpHTML(atsOpt), false); return; }
    atsOpt.comparison = res && res.comparison ? res.comparison : null;
    if (res && res.engine) atsOpt.engine = res.engine;
    const orig = atsOpt.comparison && atsOpt.comparison.original ? atsOpt.comparison.original.match_score : null;
    const opt = atsOpt.comparison && atsOpt.comparison.optimized ? atsOpt.comparison.optimized.match_score : null;
    if (orig != null) atsOpt.originalScore = orig;
    if (opt != null) atsOpt.optimizedScore = opt;
    rememberVersion();
    const qKey = atsOpt.k || jobKeyForId(atsOpt.j && atsOpt.j.id);
    if (qKey && state.realAts[qKey]) {
      state.realAts[qKey].comparison = atsOpt.comparison;
      state.realAts[qKey].originalScore = orig;
      state.realAts[qKey].optimizedScore = opt;
      lsSet(K_REAL_ATS, state.realAts);
    }
    if (qKey) {
      markJobDone('ats', qKey, formatScoreSummary(orig, opt));
      renderQueue('ats');
      renderQueue('mock');
    }
    showRunner(cmpHTML(atsOpt), false);
    refreshAtsHistory(); hooks.renderAtsWorkspace();
    if (orig != null && opt != null) {
      const diff = opt - orig;
      const dTxt = diff > 0 ? '+' + diff + ' 分' : diff < 0 ? diff + ' 分' : '持平';
      toast((fromSave ? '已保存并完成重评：' : '评分已更新：') + orig + ' → ' + opt + ' 分（' + dTxt + '）');
    } else {
      toast(fromSave ? '已保存并更新同口径评分' : '同口径评分对比已更新');
    }
  }).catch((error) => {
    if (!atsOpt) return;
    atsOpt.scoring = false; showRunner(cmpHTML(atsOpt), false);
    toast((error && (error.serverMessage || error.message)) || '评分对比失败，请重试');
  });
}

export function exportCurrentAts(kind) {
  const st = getAtsVersion();
  if (!st || !st.resumeData) { toast('当前没有可导出的简历版本'); return; }
  const finalData = applyAcceptedResume(st.resumeData, st.changes, st.acc);
  const title = [st.j && st.j.c, st.j && st.j.title].filter(Boolean).join('-') || 'ATS-Resume';
  if (kind === 'docx') {
    if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') { toast('导出接口不可用，请稍后重试'); return; }
    window.LXR.exportOptimization({ optimizationId: st.optimizationId || undefined, format: 'docx', resumeData: finalData, fileName: title })
      .then((res) => {
        if (!res || !res.blob) { toast('导出接口没有返回文件'); return; }
        downloadBlob(res.blob, res.fileName || (title + '.docx'));
        toast('已导出 Word 简历（ATS 可解析）');
      })
      .catch((error) => { toast((error && (error.serverMessage || error.message)) || '导出失败，请重试'); });
    return;
  }
  exportAtsResume(kind, finalData, title);
}

function makeTargetJob(id, company, position, region, level) {
  const c = company || '自定义目标';
  const title = position || '目标岗位';
  const hit = company ? lookupCompanyLogo(company) : { src: '', fb: '' };
  return {
    id: id || 0, c, title, city: region || '—', level: level || 'ATS 专项', payText: '',
    i: String(company || position || 'A').trim().charAt(0).toUpperCase() || 'A',
    logo: hit.src, logoFallback: hit.fb,
  };
}

export function startCustomOpt(payload) {
  if (!payload || !payload.resumeId) { toast('请先确认一份简历'); return false; }
  if (atsOpt && atsOpt.abort) { toast('上一次优化还在进行中，请稍候'); return false; }
  const j = makeTargetJob(payload.jobId, payload.targetCompany, payload.targetPosition, payload.targetRegion, 'ATS 专项');
  const head = buildRunnerHead(j, '优化中', false);
  const fallbackKey = (Number(payload.jobId) > 0 && payload.targetCompany && payload.targetPosition)
    ? jobKey({ c: payload.targetCompany, title: payload.targetPosition })
    : '';
  const activeKey = getAtsDetailJobKey() || jobKeyForId(payload.jobId) || fallbackKey;
  if (activeKey) {
    let q = qItemOf('ats', activeKey);
    if (!q) { addQueue('ats', activeKey, 'run', 'manual', j); }
    else if (q.s !== 'done') { q.s = 'run'; persist('ats'); }
    else { persist('ats'); }
  }
  atsOpt = {
    j, k: activeKey, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false, saving: false,
    resumeId: payload.resumeId, resumeName: resumeNameOf(payload.resumeId),
  };
  if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
  showRunner(head + optStageHTML(j.title));
  closeAtsPanel();
  resetOptProgress();
  animateOptReal(payload);
  return true;
}

export function openHistoryOpt(record) {
  if (!record || !record.id) return;
  const j = makeTargetJob(record.job_id, record.target_company, record.target_position, record.target_region, '历史版本 #' + record.id);
  const resumeData = record.reviewed_content || record.optimized_content || {};
  const mapped = mapRealOptimization({
    original_data: record.original_data || {}, resume_data: resumeData,
    change_items: Array.isArray(record.change_items) ? record.change_items : [],
  });
  const flags = verificationFlags(record);
  const acc = {};
  mapped.changes.forEach((c) => {
    const hit = flags[String(c.serverId)];
    if (hit) c.flagDetail = hit;
    acc[c.id] = c.status === 'skipped' ? 0 : 1;
  });
  atsOpt = {
    j, k: resolveOptJobKey(record.job_id, record.target_company, record.target_position, record.target_region), head: buildRunnerHead(j, '历史版本', true), real: true,
    realData: record, resumeData, optimizationId: record.id,
    sections: mapped.sections, changes: mapped.changes, acc,
    saved: { real: true, name: '优化版本 #' + record.id },
    comparison: record.score_comparison || null, scoring: false, saving: false, diagnosis: record.diagnosis || null,
    originalScore: record.original_score, optimizedScore: record.optimized_score,
    resumeId: record.resume_id, resumeName: resumeNameOf(record.resume_id),
    verification: record.verification || null, engine: record.engine || null,
  };
  rememberVersion();
  if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
  showRunner(cmpHTML(atsOpt));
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
      diagnosis: stored.data.diagnosis || null,
      resumeId: getSelectedAtsResumeId(), resumeName: resumeNameOf(getSelectedAtsResumeId()),
      verification: stored.data.verification || null, engine: stored.data.engine || null,
    };
    showRunner(cmpHTML(atsOpt));
    return;
  }
  const resumeId = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  if (!resumeId) {
    closeRunner('ats');
    openAtsDetailForJob(k);
    return;
  }
  if (window.LXR && window.LXR.optimizeResume && !isDone('ats', k)) {
    atsOpt = { j, k, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false };
    showRunner(head + optStageHTML(j.title));
    resetOptProgress();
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
  showRunner(head + atsGuideHTML(true, isDone('ats', k), k));
}

export function startOpt(k) {
  if (state.offJobs.has(k)) { toast('该岗位已下线，不能再做 ATS 优化'); return false; }
  if (atsOpt && atsOpt.abort && atsOpt.k !== k) {
    toast('上一次优化还在进行中，请稍候');
    hooks.go('ats');
    return false;
  }
  if (atsOpt && !atsOpt.abort && atsOpt.k !== k) {
    closeRunner('ats');
  }
  let q = qItemOf('ats', k);
  if (!q) { q = { k, s: 'wait', t: Date.now() }; state.que.ats.push(q); }
  persist('ats'); hooks.renderJobs();
  openAtsDetailForJob(k);
  return true;
}

export function saveRealOpt() {
  if (!atsOpt || !atsOpt.real || !atsOpt.optimizationId) { toast('没有可保存的优化版本'); return; }
  if (atsOpt.saving) return;
  const items = atsOpt.changes.map((c) => ({
    id: c.serverId, section: c.section, title: c.title || c.label,
    before: c.before, after: c.after, rationale: c.rationale || '',
    evidence: c.evidence || '', jd_keywords: c.jdKeywords || [],
    status: atsOpt.acc[c.id] ? 'accepted' : 'skipped',
  }));
  const reviewData = applyAcceptedResume(atsOpt.resumeData, atsOpt.changes, atsOpt.acc);
  atsOpt.saving = true;
  showRunner(cmpHTML(atsOpt), false);
  window.LXR.saveOptimization(atsOpt.optimizationId, reviewData, items).then(() => {
    if (!atsOpt) return;
    atsOpt.saving = false;
    atsOpt.saved = { auto: true, real: true, name: '优化版本 #' + atsOpt.optimizationId, folder: '', id: null };
    atsOpt.dirty = false;
    atsOpt.justSaved = true;
    rememberVersion();
    const qKey = atsOpt.k || jobKeyForId(atsOpt.j && atsOpt.j.id)
      || (atsOpt.j && Number(atsOpt.j.id) > 0 && atsOpt.j.c && atsOpt.j.title ? jobKey(atsOpt.j) : '');
    if (qKey && !atsOpt.k) atsOpt.k = qKey;
    if (qKey) {
      if (!state.realAts[qKey]) {
        state.realAts[qKey] = { data: atsOpt.realData || null, sections: atsOpt.sections || [], changes: atsOpt.changes || [], acc: atsOpt.acc || {}, saved: atsOpt.saved };
      } else {
        state.realAts[qKey].saved = atsOpt.saved;
        state.realAts[qKey].acc = atsOpt.acc;
      }
      lsSet(K_REAL_ATS, state.realAts);
      state.opt.add(qKey);
      lsSet(K_OPT, Array.from(state.opt));
    }
    let addedToMock = false;
    if (qKey) {
      const orig = atsOpt.comparison && atsOpt.comparison.original ? atsOpt.comparison.original.match_score : atsOpt.originalScore;
      const opt = atsOpt.comparison && atsOpt.comparison.optimized ? atsOpt.comparison.optimized.match_score : atsOpt.optimizedScore;
      markJobDone('ats', qKey, formatScoreSummary(orig, opt));
      addedToMock = enqueueAtsOptimizedToMock(qKey, atsOpt.j);
      renderQueue('ats');
      renderQueue('mock');
    }
    showRunner(cmpHTML(atsOpt), true);
    refreshAtsHistory(); hooks.renderAtsWorkspace();
    /* 评分接口是引擎快照重评（零积分）；保存后自动跑一次并把新分数同步到顶部闭环卡与诊断台。 */
    if (!atsOpt.comparison) {
      toast(addedToMock ? '已保存并加入 AI Mock 待模拟列表，正在同口径重评分数…' : '已保存采纳结果，正在同口径重评分数…');
      runAtsScore(true);
    } else {
      toast(addedToMock ? '已保存这次优化，并自动加入 AI Mock 待模拟列表' : '已保存这次优化');
    }
  }).catch((error) => {
    if (atsOpt) { atsOpt.saving = false; showRunner(cmpHTML(atsOpt), false); }
    toast((error && (error.serverMessage || error.message)) || '保存失败，请重试');
  });
}

function acceptanceChanged() {
  if (!atsOpt) return;
  atsOpt.justSaved = false;
  if (atsOpt.saved) atsOpt.dirty = true;
  /* 当前采纳版已经变了，旧对比分不再对应当前勾选状态；保存后会自动重评。 */
  if (atsOpt.comparison) atsOpt.comparison = null;
  showRunner(cmpHTML(atsOpt), false);
  hooks.renderJobs();
}

export function toggleChange(id) {
  if (!atsOpt) return;
  atsOpt.acc[id] = atsOpt.acc[id] ? 0 : 1;
  acceptanceChanged();
}
export function setChangeAcceptance(id, accept) {
  if (!atsOpt || Number(Boolean(atsOpt.acc[id])) === (accept ? 1 : 0)) return;
  atsOpt.acc[id] = accept ? 1 : 0;
  acceptanceChanged();
}
export function setCompareScope(scope) {
  if (!atsOpt) return;
  atsOpt.scope = scope === 'full' ? 'full' : 'changes';
  if (atsOpt.scope === 'full') atsOpt.secFilter = 'all';
  showRunner(cmpHTML(atsOpt), false);
}
export function setCompareSection(secKey) {
  if (!atsOpt) return;
  atsOpt.secFilter = secKey || 'all';
  if (atsOpt.secFilter !== 'all') atsOpt.scope = 'changes';
  showRunner(cmpHTML(atsOpt), false);
}

/* 模块级确认：状态仍从逐条 acc 派生，保存时照旧逐条写 accepted / skipped。
   「采纳本模块」不自动勾选引擎标记的待复核条目，避免整块操作绕过原文溯源校验。 */
export function setModuleAcceptance(sec, mode) {
  if (!atsOpt) return;
  let changed = false;
  atsOpt.changes.forEach((c) => {
    if (c.sec !== sec) return;
    if (mode === 'accept') {
      if (!c.flagDetail && !atsOpt.acc[c.id]) { atsOpt.acc[c.id] = 1; changed = true; }
    } else if (mode === 'skip') {
      if (atsOpt.acc[c.id]) { atsOpt.acc[c.id] = 0; changed = true; }
    }
  });
  if (changed) {
    acceptanceChanged();
  } else if (mode === 'accept') {
    const hasFlaggedOff = atsOpt.changes.some((c) => c.sec === sec && c.flagDetail && !atsOpt.acc[c.id]);
    if (hasFlaggedOff) toast('该板块含需复核条目，请核对原文依据后手动点「✓ 采纳」');
  }
}

const COMPARE_TABS = ['compare', 'report', 'keywords', 'history'];

/* 标签页状态放在 atsOpt 上：逐条/模块采纳会整块重绘 runner，但不会把用户弹回第一页。 */
export function setCompareTab(tab) {
  if (!atsOpt) return;
  const next = COMPARE_TABS.indexOf(tab) > -1 ? tab : 'compare';
  atsOpt.tab = next;
  if (next === 'history' && !getAtsHistoryState().loaded) refreshAtsHistory();
  showRunner(cmpHTML(atsOpt), false);
}

/* 历史分页/刷新完成后由 ats-workspace 回调，只重绘对照页，不重新拉历史。 */
export function refreshAtsCompareView() {
  if (!atsOpt || !atsOpt.resumeData) return;
  showRunner(cmpHTML(atsOpt), false);
}

export function openRunner(type, k) {
  state.runCtx[type] = k;
  const j = findJob(k);
  if (!j) return;
  const head = buildRunnerHead(j, isDone(type, k) ? (type === 'ats' ? '已优化' : '已完成') : '待开始', isDone(type, k), type);
  if (type === 'ats') {
    closeAtsPanel();
    renderAts(j, k, head);
  } else {
    if (typeof hooks.selectMockJob === 'function' && hooks.selectMockJob(k)) return;
    const ms = $('#mockSetup'); if (ms) ms.hidden = true;
    hooks.renderMockEntry(j, head, k);
    const box = $('#mockRunner'); if (box) box.hidden = false;
    const listBox = $('#mockBox'); if (listBox) listBox.hidden = true;
  }
}

export function closeRunner(type) {
  state.runCtx[type] = null;
  if (type === 'ats') {
    if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
    atsOpt = null;
    stopOptProgress();
    const runner = $('#atsRunner'); if (runner) runner.hidden = true;
    setRunnerFocus(false);
    hooks.renderAtsWorkspace();
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = false;
    const runner = $('#mockRunner'); if (runner) runner.hidden = true;
    const box = $('#mockBox'); if (box) box.hidden = false;
  }
  renderQueue(type);
}
