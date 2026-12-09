// ATS optimization runner: server rewrite, diff comparison, change toggles, and dirty-exit confirmation.
import {
  state, hooks, K_OPT, K_REAL_ATS, lsSet, countryLabel, realResumeId, findJob, applyCredits,
} from './state.js';
import { $, key, esc, jobMetaLine, toast } from './ui.js';
import { isDone, qItemOf, markJobDone, persist, renderQueue } from './queue.js';

const OPT_STEPS = ['解析 JD 里的关键词', '对齐你的经历与项目条目', '把要点改写成结果导向', '按 ATS 规则校验排版', '生成左右对比版本'];
const REAL_SECTION_LABEL = {
  summary: '个人简介', skills: '技能', experience: '经历', education: '教育',
  projects: '项目', certifications: '证书', contact: '联系方式',
};

let atsOpt = null;
let optTimer = null;
let dvCtx = null;

export function getAtsOpt() { return atsOpt; }

function optAccepted() {
  let n = 0;
  atsOpt.changes.forEach((c) => { if (atsOpt.acc[c.id]) n++; });
  return n;
}

function optStageHTML() {
  return '<div class="optwrap">'
    + '<div class="optbig">正在按「' + esc(atsOpt.j.title) + '」改写简历…</div>'
    + '<div class="optsub">只改这个岗位在意的部分，原文不动，改完给你左右对照</div>'
    + '<div class="optbar"><i id="optFill"></i></div>'
    + '<ul class="optsteps">' + OPT_STEPS.map((t, i) => (
      '<li class="ostep" id="os' + i + '"><span class="ok">✓</span><span>' + t + '</span></li>'
    )).join('') + '</ul></div>';
}

function atsGuideHTML(hasResume, done, k) {
  const title = !hasResume ? '先上传一份简历，再做 ATS 优化'
    : done ? '这次的对比结果不在本机' : '暂时不能开始 ATS 优化';
  const note = !hasResume
    ? 'ATS 优化需要一份已解析的真实简历：上传后按目标岗位 JD 改写，原文与改后左右对照，采纳结果由服务端记录。'
    : done
      ? '历史记录还在，但服务端返回的逐条改动没有缓存在本机。重跑一次会重新请求服务端并生成新的对比。'
      : '优化接口暂时不可用，稍后刷新重试。没有服务端结果时不会用本地演示数据凑一份对比。';
  return '<div class="rsec"><h4>' + title + '</h4>'
    + '<p class="dnanote">' + note + '</p>'
    + '<div class="ractions">'
    + (hasResume ? '' : '<button class="btn-lime" data-go="resume">去上传简历</button>')
    + (hasResume && done && k ? '<button class="btn-lime" data-rerun="ats" data-k="' + esc(k) + '">重跑一次</button>' : '')
    + '<button class="btn-ghost" data-back="ats">返回列表</button></div></div>';
}

function sectionsFromOriginal(od) {
  od = od || {};
  const sections = [];
  function push(k, h, lines) {
    lines = (lines || []).filter((x) => String(x || '').trim());
    if (lines.length) sections.push({ key: k, h, lines: lines.map(String) });
  }
  push('summary', '个人简介', [od.summary]);
  push('skills', '技能', (od.skills || []).map(String));
  const exp = [];
  (od.experience || []).forEach((e) => {
    exp.push([e.title, e.company, e.location, e.period].filter(Boolean).join(' · '));
    (e.highlights || []).forEach((x) => { exp.push(String(x)); });
  });
  push('experience', '经历', exp);
  const edu = [];
  (od.education || []).forEach((e) => {
    edu.push([e.degree, e.school, e.major, e.period, e.gpa].filter(Boolean).join(' · '));
  });
  push('education', '教育', edu);
  const proj = [];
  (od.projects || []).forEach((p) => {
    proj.push([p.name, p.role, p.period].filter(Boolean).join(' · '));
    if (p.description) proj.push(String(p.description));
    (p.highlights || []).forEach((x) => { proj.push(String(x)); });
  });
  push('projects', '项目', proj);
  push('certifications', '证书', (od.certifications || []).map(String));
  return sections;
}

function mapRealOptimization(data) {
  const sections = sectionsFromOriginal(data.original_data || {});
  function sectionIndex(secKey) {
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].key === secKey) return i;
    }
    sections.push({ key: secKey, h: REAL_SECTION_LABEL[secKey] || '其他', lines: [] });
    return sections.length - 1;
  }
  const changes = [];
  (data.change_items || []).forEach((item, idx) => {
    let secKey = String(item.section || '').toLowerCase();
    if (!REAL_SECTION_LABEL[secKey]) secKey = 'summary';
    const sec = sectionIndex(secKey);
    const before = String(item.before || '').trim();
    let line = -1;
    if (before) {
      sections[sec].lines.some((text, li) => {
        if (text.trim() === before || text.indexOf(before) > -1) { line = li; return true; }
        return false;
      });
    }
    const add = !before || line < 0;
    changes.push({
      id: idx, sec, line: add ? sections[sec].lines.length : line, add,
      before, after: String(item.after || ''), kind: REAL_SECTION_LABEL[secKey] || '改动',
      label: String(item.title || '').slice(0, 40), w: 4,
      serverId: item.id, section: secKey, title: item.title, rationale: item.rationale,
    });
  });
  return { sections, changes };
}

function cvLineLeft(c, t) {
  return '<div class="cvline old"><b class="cnum">' + (c.id + 1) + '</b><span>' + esc(t) + '</span></div>';
}

function cvLineRight(c, t, on) {
  const txt = on ? c.after : (t || '（不新增这一行）');
  return '<div class="cvline mod' + (on ? '' : ' skip') + '">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<div class="cvtext"><span class="cvnew">' + esc(txt) + '</span>'
    + '<span class="cvkind">' + c.kind + ' · ' + esc(c.label) + (on ? '' : ' · 已跳过') + '</span></div>'
    + '<button class="cvtog' + (on ? ' on' : '') + '" data-cvh="' + c.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? '采纳' : '跳过') + '</button>'
    + '</div>';
}

function cmpHTML() {
  const st = atsOpt, secs = st.sections || [];
  if (!st.changes.length) {
    return '<div class="cmpacts"><div class="cmpnote">服务端这次没有返回可改写的条目（可能是简历原文与该岗位 JD 已经对齐）。可以换一份简历或换个岗位再试。</div>'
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
  const saveArea = st.saved
    ? '<div class="savedbar"><b>已保存这次优化</b><span>服务端已记录采纳结果（' + acc + '/' + n + ' 处）</span>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回列表</button>'
      + '<button class="btn-lime" data-cvsave>再次保存</button></div></div>'
    : '<div class="cmpacts"><div class="cmpnote">勾「跳过」的改动会还原成原文；确认后保存，服务端会记录这次采纳结果。</div>'
      + '<div class="cmpbtns">'
      + '<button class="btn-ghost" data-cvdiscard>放弃，保留原简历</button>'
      + '<button class="btn-lime" data-cvsave>保存这次优化</button></div></div>';
  return '<div class="cmpbar">'
    + '<div class="cmpstat">服务端优化 · 共 <b>' + n + '</b> 处改动 · 已采纳 <b>' + acc + '</b> 处</div>'
    + '</div>'
    + '<div class="cmp">'
    + '<div class="paper"><div class="ph"><span class="t">优化前 · 原文</span><span class="n">简历</span></div><div class="pbody">' + left + '</div></div>'
    + '<div class="paper after"><div class="ph"><span class="t">优化后 · ' + (st.saved ? '已保存' : '待确认') + '</span><span class="n">荧光黄 = 改动</span></div><div class="pbody">' + right + '</div></div>'
    + '</div>'
    + saveArea;
}

function animateOptReal(j, resumeId) {
  clearTimeout(optTimer);
  let i = 0;
  function tick() {
    const el = $('#os' + i); if (el) el.classList.add('on');
    i++;
    const fill = $('#optFill'); if (fill) fill.style.width = Math.round(i / OPT_STEPS.length * 100) + '%';
    if (i < OPT_STEPS.length) optTimer = setTimeout(tick, 400);
  }
  tick();
  window.LXR.optimizeResume({
    resumeId: Number(resumeId),
    jobId: Number(j.id),
    targetCompany: j.c,
    targetPosition: j.title,
    targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
  }).then((data) => {
    if (!atsOpt) return;
    clearTimeout(optTimer);
    const mapped = mapRealOptimization(data);
    atsOpt.realData = data;
    atsOpt.resumeData = data.resume_data || {};
    atsOpt.optimizationId = data.optimization_id;
    atsOpt.sections = mapped.sections;
    atsOpt.changes = mapped.changes;
    atsOpt.acc = {};
    mapped.changes.forEach((c) => { atsOpt.acc[c.id] = 1; });
    state.realAts[atsOpt.k] = {
      data, sections: mapped.sections, changes: mapped.changes, acc: atsOpt.acc, saved: null,
    };
    lsSet(K_REAL_ATS, state.realAts);
    state.opt.add(atsOpt.k);
    lsSet(K_OPT, Array.from(state.opt));
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    const pil = $('#atsRunner .pil');
    if (pil) { pil.className = 'pil done'; pil.innerHTML = '<i></i>已优化'; }
    markJobDone('ats', atsOpt.k, '优化结果已保存');
    hooks.renderJobs();
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); });
    toast('优化完成：逐条采纳后可保存这次优化');
  }).catch((error) => {
    clearTimeout(optTimer);
    if (!atsOpt) return;
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const failedK = atsOpt.k;
    const failedQueue = qItemOf('ats', failedK);
    if (failedQueue && failedQueue.s === 'run') { failedQueue.s = 'wait'; persist('ats'); }
    atsOpt = { j: atsOpt.j, k: failedK, head: atsOpt.head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
    $('#atsRunner').innerHTML = atsOpt.head + atsGuideHTML(true, isDone('ats', failedK), failedK);
    if (isLocal && error.status === 500) toast('本地只读：优化接口不可用');
    else toast('优化失败：' + (error.status ? 'HTTP ' + error.status : (error.message || '请稍后重试')));
  });
}

function startRealAts(j, k, head, resumeId) {
  atsOpt = { j, k, head, changes: [], acc: {}, saved: null, real: true };
  $('#atsRunner').innerHTML = head + optStageHTML();
  animateOptReal(j, resumeId);
}

function renderAts(j, k, head) {
  const stored = state.realAts[k];
  if (stored && stored.data) {
    atsOpt = {
      j, k, head, real: true,
      realData: stored.data, resumeData: stored.data.resume_data, optimizationId: stored.data.optimization_id,
      sections: stored.sections || [], changes: stored.changes || [], acc: stored.acc || {}, saved: stored.saved || null,
    };
    $('#atsRunner').innerHTML = head + cmpHTML();
    return;
  }
  const resumeId = realResumeId();
  if (resumeId && window.LXR && window.LXR.optimizeResume && !isDone('ats', k)) {
    startRealAts(j, k, head, resumeId);
    return;
  }
  atsOpt = { j, k, head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
  $('#atsRunner').innerHTML = head + atsGuideHTML(!!resumeId, isDone('ats', k), k);
}

export function startOpt(k) {
  if (state.offJobs.has(k)) { toast('该岗位已下线，不能再做 ATS 优化'); return false; }
  if (!(realResumeId() && window.LXR && window.LXR.optimizeResume)) {
    hooks.go('ats'); openRunner('ats', k);
    toast('先上传一份简历，再做 ATS 优化');
    return false;
  }
  let q = qItemOf('ats', k);
  if (!q) { q = { k, s: 'run', t: Date.now() }; state.que.ats.push(q); }
  else if (q.s !== 'done') { q.s = 'run'; }
  persist('ats'); hooks.renderJobs();
  hooks.go('ats'); openRunner('ats', k);
  return true;
}

function splitSkillList(text) {
  return String(text || '').split(/[,;，；、·|]/).map((x) => x.trim()).filter(Boolean);
}

function applyAcceptedResume(data) {
  const out = JSON.parse(JSON.stringify(data || {}));
  const changes = (atsOpt && atsOpt.changes) || [];
  const acc = (atsOpt && atsOpt.acc) || {};
  function replaceText(value) {
    if (typeof value !== 'string') return value;
    for (let i = 0; i < changes.length; i++) {
      const c = changes[i];
      if (acc[c.id] || !c.after) continue;
      if (value.indexOf(c.after) > -1) value = value.replace(c.after, c.before || '');
    }
    return value;
  }
  changes.forEach((c) => {
    if (acc[c.id] || !c.after) return;
    if (c.section === 'skills') {
      const afterSkills = splitSkillList(c.after), beforeSkills = splitSkillList(c.before);
      const nextSkills = [];
      (out.skills || []).forEach((skill) => {
        let text = String(skill);
        if (afterSkills.indexOf(text) > -1 || text === c.after) {
          if (beforeSkills.indexOf(text) < 0) beforeSkills.forEach((x) => { if (nextSkills.indexOf(x) < 0) nextSkills.push(x); });
          return;
        }
        if (text.indexOf(c.after) > -1) {
          text = text.replace(c.after, c.before || '');
          splitSkillList(text).forEach((x) => { if (nextSkills.indexOf(x) < 0) nextSkills.push(x); });
          return;
        }
        if (nextSkills.indexOf(text) < 0) nextSkills.push(text);
      });
      beforeSkills.forEach((x) => {
        if ((out.skills || []).indexOf(x) > -1 && nextSkills.indexOf(x) < 0) nextSkills.push(x);
      });
      out.skills = nextSkills;
      return;
    }
    if (c.section === 'summary') { out.summary = replaceText(out.summary); return; }
    if (c.section === 'experience') {
      (out.experience || []).forEach((entry) => {
        entry.title = replaceText(entry.title);
        entry.company = replaceText(entry.company);
        entry.highlights = (entry.highlights || []).map(replaceText).filter(Boolean);
      });
    } else if (c.section === 'projects') {
      (out.projects || []).forEach((entry) => {
        entry.name = replaceText(entry.name);
        entry.description = replaceText(entry.description);
        entry.highlights = (entry.highlights || []).map(replaceText).filter(Boolean);
      });
    } else if (c.section === 'education') {
      (out.education || []).forEach((entry) => {
        entry.degree = replaceText(entry.degree);
        entry.major = replaceText(entry.major);
      });
    } else if (c.section === 'certifications') {
      out.certifications = (out.certifications || []).map(replaceText).filter(Boolean);
    }
  });
  return out;
}

export function saveRealOpt() {
  if (!atsOpt || !atsOpt.real || !atsOpt.optimizationId) { toast('没有可保存的优化版本'); return; }
  const items = atsOpt.changes.map((c) => ({
    id: c.serverId, section: c.section, title: c.title || c.label,
    before: c.before, after: c.after, rationale: c.rationale || '',
    status: atsOpt.acc[c.id] ? 'accepted' : 'skipped',
  }));
  const reviewData = applyAcceptedResume(atsOpt.resumeData);
  window.LXR.saveOptimization(atsOpt.optimizationId, reviewData, items).then(() => {
    atsOpt.saved = { auto: true, real: true, name: '优化版本 #' + atsOpt.optimizationId, folder: '', id: null };
    atsOpt.dirty = false;
    if (state.realAts[atsOpt.k]) {
      state.realAts[atsOpt.k].saved = atsOpt.saved;
      state.realAts[atsOpt.k].acc = atsOpt.acc;
      lsSet(K_REAL_ATS, state.realAts);
    }
    $('#atsRunner').innerHTML = atsOpt.head + cmpHTML();
    toast('已保存这次优化');
  }).catch((error) => {
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocal && error.status === 500) toast('本地只读：无法保存到服务端');
    else toast('保存失败，请重试');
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

export function closeDirty() {
  $('#dvMask').classList.remove('on');
  dvCtx = null;
}

export function keepOrigOpt() {
  const st = atsOpt;
  if (!st) return;
  if (st.real && state.realAts[st.k]) st.acc = state.realAts[st.k].acc || {};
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
  const head = '<div class="rhead">'
    + '<button class="back" data-back="' + type + '">'
    + '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 5-7 7 7 7"/></svg>'
    + '返回列表</button>'
    + (isDone(type, k)
      ? '<span class="pil done"><i></i>' + (type === 'ats' ? '已优化' : '已完成') + '</span>'
      : '<span class="pil run"><i></i>待开始</span>') + '</div>'
    + '<div class="rtop"><div class="tile">' + esc(j.i) + '</div><div>'
    + '<h2>' + esc(j.title) + '</h2>'
    + '<p>' + jobMetaLine(j) + ' · ' + esc(j.payText) + '</p></div></div>';

  if (type === 'ats') {
    renderAts(j, k, head);
  } else {
    const hasResume = !!(realResumeId() && window.LXR && window.LXR.interviewChat);
    box.innerHTML = head
      + '<div class="meter"><div class="mrow"><span>真实 AI 面试</span>'
      + '<b class="num" style="font-size:17px">文字作答 · 结束后出报告</b></div></div>'
      + (hasResume
        ? '<p class="useres-note" style="margin-top:14px">面试官会按岗位 JD 和你已解析的简历逐题提问，回答用文字提交；结束后生成报告，报告只在本页展示，不写回本机。</p>'
          + '<div class="ractions"><button class="btn-dark" data-ristart="' + esc(key(j)) + '">开始真实 AI 面试</button>'
          + '<button class="btn-ghost" data-go="resume">查看简历</button></div>'
        : '<div class="rsec"><h4>先上传一份简历，再开始 AI 面试</h4>'
          + '<p class="dnanote">AI 面试需要一份已解析的真实简历：面试官会按简历里的项目和技能追问，没有简历时不会用本地题库凑一场。</p>'
          + '<div class="ractions"><button class="btn-lime" data-go="resume">去上传简历</button>'
          + '<button class="btn-ghost" data-back="mock">返回列表</button></div></div>');
  }
  box.hidden = false;
  listBox.hidden = true;
}

export function closeRunner(type) {
  state.runCtx[type] = null;
  if (type === 'ats') { atsOpt = null; clearTimeout(optTimer); }
  $(type === 'ats' ? '#atsRunner' : '#mockRunner').hidden = true;
  $(type === 'ats' ? '#atsBox' : '#mockBox').hidden = false;
  renderQueue(type);
}
