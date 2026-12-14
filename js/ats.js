// ATS optimization runner: server rewrite, side-by-side diff, score comparison, history restore, and export.
import {
  state, hooks, K_OPT, K_REAL_ATS, lsSet, countryLabel, realResumeId, confirmedResumeId, findJob, applyCredits,
} from './state.js';
import { $, esc, jobMetaLine, toast } from './ui.js';
import { isDone, qItemOf, markJobDone, persist, renderQueue } from './queue.js';
import {
  applyAcceptedResume, scoreComparisonHTML, exportAtsResume,
  mapRealOptimization, cvLineLeft, cvLineRight, OPT_STEPS, optStageHTML, atsGuideHTML,
} from './ats-export.js';
import { getSelectedAtsResumeId, refreshAtsHistory } from './ats-workspace.js';

let atsOpt = null;
let optTimer = null;
let dvCtx = null;

export function getAtsOpt() { return atsOpt; }

function optAccepted() {
  let n = 0;
  atsOpt.changes.forEach((c) => { if (atsOpt.acc[c.id]) n++; });
  return n;
}

function cmpHTML() {
  const st = atsOpt, secs = st.sections || [];
  if (!st.changes.length) {
    return '<div class="cmpacts"><div class="cmpnote">服务端这次没有返回可改写的条目（可能简历原文与该岗位 JD 已对齐）。可换岗位或调整 JD 后重试。</div>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回列表</button></div></div>';
  }
  const map = {};
  st.changes.forEach((c) => { if (!c.add) map[c.sec + '|' + c.line] = c; });
  let left = '', right = '';
  secs.forEach((sec, si) => {
    const lh = '<div class="cvsec"><div class="cvh">' + esc(sec.h) + '</div>';
    left += lh; right += lh;
    sec.lines.forEach((t, li) => {
      const c = map[si + '|' + li];
      left += c ? cvLineLeft(c, t) : '<div class="cvline">' + esc(t) + '</div>';
      right += c ? cvLineRight(c, t, st.acc[c.id]) : '<div class="cvline">' + esc(t) + '</div>';
    });
    st.changes.forEach((c) => {
      if (c.add && c.sec === si) {
        left += '<div class="cvline" style="height:2px"></div>';
        right += cvLineRight(c, '', st.acc[c.id]);
      }
    });
    left += '</div>'; right += '</div>';
  });
  const n = st.changes.length, acc = optAccepted();
  const exportBar = '<div class="ats-export-bar">'
    + '<span>导出当前采纳版本（' + acc + '/' + n + ' 处改动）：</span>'
    + '<div class="aeb-btns">'
    + '<button class="btn-ghost" type="button" data-ats-export="pdf">打印 / 导出 PDF</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="md">下载 Markdown</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="copy">复制纯文本</button>'
    + '</div></div>';
  const saveArea = st.saved
    ? '<div class="savedbar"><b>已保存这次优化</b><span>服务端已记录采纳结果（' + acc + '/' + n + ' 处）</span>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回列表</button>'
      + '<button class="btn-lime" data-cvsave>保存更新</button></div></div>'
    : '<div class="cmpacts"><div class="cmpnote">勾「跳过」的改动会还原成原文；确认后保存，服务端会记录这次采纳结果。</div>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-cvdiscard>放弃，保留原简历</button>'
      + '<button class="btn-lime" data-cvsave>保存这次优化</button></div></div>';
  return '<div class="cmpbar">'
    + '<div class="cmpstat">AI 仅润色表达与对齐关键词，绝不编造经历 · 共 <b>' + n + '</b> 处改动 · 已采纳 <b>' + acc + '</b> 处</div>'
    + '</div>'
    + '<div class="cmp">'
    + '<div class="paper"><div class="ph"><span class="t">优化前 · 原文</span><span class="n">简历</span></div><div class="pbody">' + left + '</div></div>'
    + '<div class="paper after"><div class="ph"><span class="t">优化后 · ' + (st.saved ? '已保存' : '待确认') + '</span><span class="n">荧光黄 = 改动</span></div><div class="pbody">' + right + '</div></div>'
    + '</div>'
    + scoreComparisonHTML(st.comparison, st.scoring, st.optimizationId)
    + exportBar
    + saveArea;
}

function buildRunnerHead(j, statusLabel, isDoneState) {
  return '<div class="rhead">'
    + '<button class="back" data-back="ats">'
    + '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 5-7 7 7 7"/></svg>'
    + '返回列表</button>'
    + '<span class="pil ' + (isDoneState ? 'done' : 'run') + '"><i></i>' + esc(statusLabel) + '</span></div>'
    + '<div class="rtop"><div class="tile">' + esc(j.i || 'A') + '</div><div>'
    + '<h2>' + esc(j.title || '目标岗位') + '</h2>'
    + '<p>' + jobMetaLine(j) + (j.payText ? ' · ' + esc(j.payText) : '') + '</p></div></div>';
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
    atsOpt.abort = null;
    atsOpt.realData = data;
    atsOpt.resumeData = data.resume_data || {};
    atsOpt.optimizationId = data.optimization_id;
    atsOpt.sections = mapped.sections;
    atsOpt.changes = mapped.changes;
    atsOpt.acc = {};
    mapped.changes.forEach((c) => { atsOpt.acc[c.id] = 1; });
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
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    const pil = $('#atsRunner .pil');
    if (pil) { pil.className = 'pil done'; pil.innerHTML = '<i></i>已优化'; }
    refreshAtsHistory();
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); });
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
    $('#atsRunner').innerHTML = atsOpt.head + atsGuideHTML(true, failedK ? isDone('ats', failedK) : false, failedK);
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
  $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
  window.LXR.scoreOptimization(atsOpt.optimizationId).then((res) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    atsOpt.comparison = res && res.comparison ? res.comparison : null;
    if (atsOpt.k && state.realAts[atsOpt.k]) {
      state.realAts[atsOpt.k].comparison = atsOpt.comparison;
      lsSet(K_REAL_ATS, state.realAts);
    }
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    refreshAtsHistory();
    toast('同口径评分对比已更新');
  }).catch((error) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    toast((error && (error.serverMessage || error.message)) || '评分对比失败，请重试');
  });
}

export function exportCurrentAts(kind) {
  if (!atsOpt || !atsOpt.resumeData) { toast('当前没有可导出的简历版本'); return; }
  const finalData = applyAcceptedResume(atsOpt.resumeData, atsOpt.changes, atsOpt.acc);
  const title = [atsOpt.j && atsOpt.j.c, atsOpt.j && atsOpt.j.title].filter(Boolean).join('-') || 'ATS-Resume';
  exportAtsResume(kind, finalData, title);
}

export function startCustomOpt(payload) {
  if (!payload || !payload.resumeId) { toast('请先确认一份简历'); return false; }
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
  $('#atsRunner').innerHTML = head + optStageHTML(j.title);
  $('#atsRunner').hidden = false;
  $('#atsBox').hidden = true;
  const ws = $('#atsWorkspace'); if (ws) ws.hidden = true;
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
  const acc = {};
  mapped.changes.forEach((c) => { acc[c.id] = c.status === 'skipped' ? 0 : 1; });
  const head = buildRunnerHead(j, '历史版本', true);
  atsOpt = {
    j, k: '', head, real: true,
    realData: record, resumeData, optimizationId: record.id,
    sections: mapped.sections, changes: mapped.changes, acc,
    saved: { real: true, name: '优化版本 #' + record.id },
    comparison: record.score_comparison || null, scoring: false,
  };
  $('#atsRunner').innerHTML = head + cmpHTML();
  $('#atsRunner').hidden = false;
  $('#atsBox').hidden = true;
  const ws = $('#atsWorkspace'); if (ws) ws.hidden = true;
}

function renderAts(j, k, head) {
  const stored = state.realAts[k];
  if (stored && stored.data) {
    atsOpt = {
      j, k, head, real: true,
      realData: stored.data, resumeData: stored.data.resume_data, optimizationId: stored.data.optimization_id,
      sections: stored.sections || [], changes: stored.changes || [], acc: stored.acc || {}, saved: stored.saved || null,
      comparison: stored.comparison || null, scoring: false,
    };
    $('#atsRunner').innerHTML = head + cmpHTML();
    return;
  }
  const resumeId = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  if (resumeId && window.LXR && window.LXR.optimizeResume && !isDone('ats', k)) {
    atsOpt = { j, k, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false };
    $('#atsRunner').innerHTML = head + optStageHTML(j.title);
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
  $('#atsRunner').innerHTML = head + atsGuideHTML(!!resumeId, isDone('ats', k), k);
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
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    refreshAtsHistory();
    toast('已保存这次优化');
  }).catch((error) => {
    toast((error && (error.serverMessage || error.message)) || '保存失败，请重试');
  });
}

function openDirty() {
  if (!atsOpt) return;
  const j = atsOpt.j;
  dvCtx = { k: atsOpt.k };
  $('#dvTile').textContent = j.i;
  $('#dvJob').textContent = j.title;
  $('#dvMeta').textContent = j.c + ' · ' + j.city;
  $('#dvNote').textContent = '现在采纳 ' + optAccepted() + '/' + atsOpt.changes.length + ' 处。'
    + '不保存返回列表会回到上次已保存的采纳结果。';
  $('#dvMask').classList.add('on');
}

export function closeDirty() { $('#dvMask').classList.remove('on'); dvCtx = null; }

export function keepOrigOpt() {
  const st = atsOpt;
  if (!st) return;
  if (st.real && st.k && state.realAts[st.k]) st.acc = state.realAts[st.k].acc || {};
  closeDirty();
  closeRunner('ats');
  hooks.renderJobs();
  toast('已返回列表，没有保存这次的改动');
}

export function requestExit(type) {
  if (type === 'ats' && atsOpt && atsOpt.saved && atsOpt.dirty) { openDirty(); return; }
  closeRunner(type);
}

export function toggleChange(id) {
  if (!atsOpt) return;
  atsOpt.acc[id] = atsOpt.acc[id] ? 0 : 1;
  if (atsOpt.saved) atsOpt.dirty = true;
  $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
  hooks.renderJobs();
}

export function discardOpt() {
  if (!atsOpt) return;
  closeRunner('ats');
  hooks.go('ats');
  hooks.renderJobs();
  toast('已保留原简历，没有保存任何改动');
}

export function openRunner(type, k) {
  state.runCtx[type] = k;
  const j = findJob(k);
  if (!j) return;
  const box = $(type === 'ats' ? '#atsRunner' : '#mockRunner');
  const listBox = $(type === 'ats' ? '#atsBox' : '#mockBox');
  const head = buildRunnerHead(j, isDone(type, k) ? (type === 'ats' ? '已优化' : '已完成') : '待开始', isDone(type, k));
  if (type === 'ats') {
    const ws = $('#atsWorkspace'); if (ws) ws.hidden = true;
    renderAts(j, k, head);
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = true;
    hooks.renderMockEntry(j, head);
  }
  box.hidden = false;
  listBox.hidden = true;
}

export function closeRunner(type) {
  state.runCtx[type] = null;
  if (type === 'ats') {
    if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
    atsOpt = null;
    clearTimeout(optTimer);
    const ws = $('#atsWorkspace'); if (ws) ws.hidden = false;
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = false;
  }
  $(type === 'ats' ? '#atsRunner' : '#mockRunner').hidden = true;
  $(type === 'ats' ? '#atsBox' : '#mockBox').hidden = false;
  renderQueue(type);
}
