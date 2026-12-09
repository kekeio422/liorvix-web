// Real AI mock interview (SSE streaming dialog, multi-turn answers, and evaluation report).
import { realResumeId, findJob } from './state.js';
import { $, key, esc, toast } from './ui.js';
import { markJobDone } from './queue.js';

let ri = null;
let riSeq = 0;
const RI_ROUNDS = 1;

export function getRealInterview() { return ri; }

function riAlive(run) { return !!ri && !!run && ri.id === run.id && !run.closed; }

function riRand() {
  return 'web-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function riIsLocal() {
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

function riPill(text, tone) {
  const el = $('#riPill'); if (!el) return;
  el.textContent = text;
  el.className = 'ripill' + (tone ? ' ' + tone : '');
}

function riStatus(text, tone) {
  const el = $('#riStatus'); if (!el) return;
  el.textContent = text;
  el.className = 'ristatus' + (tone ? ' ' + tone : '');
}

function riHint(text) {
  const el = $('#riHint'); if (el) el.textContent = text;
}

function riQuestion(text) {
  const el = $('#riQ'); if (el) el.textContent = text || '正在联系面试官…';
}

function riScroll() {
  const box = $('#riChat');
  if (box) box.scrollTop = box.scrollHeight;
}

// Server text must use textContent rather than innerHTML.
function riMsg(role, text, who) {
  const box = $('#riChat'); if (!box) return null;
  const el = document.createElement('div');
  el.className = 'ribubble ' + role;
  const label = document.createElement('span');
  label.className = 'riwho';
  label.textContent = who || (role === 'ai' ? '面试官' : role === 'me' ? '你' : '系统');
  const p = document.createElement('p');
  p.textContent = text || '';
  el.appendChild(label);
  el.appendChild(p);
  box.appendChild(el);
  riScroll();
  return p;
}

function riSync() {
  if (!ri) return;
  const run = ri;
  const canAnswer = !!(run.ready && !run.busy && !run.ended && !run.completed && !run.summaryRequested && run.sessionId);
  const send = $('#riSend'), text = $('#riText'), end = $('#riEnd');
  if (send) send.disabled = !canAnswer;
  if (text) text.disabled = !canAnswer;
  if (end) end.disabled = !run.sessionId || run.ended || run.summaryRequested;
  if (canAnswer) {
    const box = $('#riText');
    if (box && document.activeElement !== box) box.focus();
  }
}

function riErrorText(error) {
  const status = error && error.status;
  const raw = (error && error.message) || '';
  const local = riIsLocal();
  if (status === 402) return '积分不足：真实 AI 面试暂不可用，可以先去积分页查看余额';
  if (status === 403) return local ? '本地只读：真实 AI 面试暂不可用（HTTP 403）' : '当前账号没有真实面试权限';
  if (status === 409) return raw || '面试进度已变化，请刷新后重新开始';
  if (status === 429) return '请求太频繁，等一会儿再试';
  if (status === 500 || status === 502 || status === 503) {
    return local ? '本地只读：真实 AI 面试暂不可用（HTTP ' + status + '）' : '真实面试服务暂时不可用（HTTP ' + status + '）';
  }
  if (status) return '真实面试请求失败（HTTP ' + status + '）' + (raw ? '：' + raw : '');
  return raw || '网络中断，请稍后重试';
}

function riHardFail(error) {
  const status = error && error.status;
  return status === 402 || status === 403 || status === 500 || status === 502 || status === 503;
}

function riSetStatusSafe(run, text) {
  if (riAlive(run)) riStatus(text);
}

function kindLabel(kind) {
  if (kind === 'end') return '已收尾，正在整理报告…';
  if (kind === 'answer') return '追问说完了，接着回答';
  return '问题说完了，轮到你了';
}

function riRenderReport(run, report) {
  if (!riAlive(run)) return;
  run.busy = false;
  run.reportDone = true;
  if (run.k) markJobDone('mock', run.k, '面试报告已生成');
  riSync();
  const box = $('#riRep'); if (!box) return;
  const verdict = (report && report.verdict) || {};
  const radar = report && Array.isArray(report.radar) ? report.radar : [];
  const plan = (report && report.actionPlan) || {};
  const grade = verdict.grade ? esc(verdict.grade) : '—';
  const hire = verdict.hireLevel ? esc(verdict.hireLevel) : (verdict.pass ? '通过' : '未通过');
  const headline = verdict.headline ? esc(verdict.headline) : '这场面试已完成';
  const vote = verdict.vote ? esc(verdict.vote) : (verdict.pass ? 'PASS' : 'NO PASS');

  let html = '<div class="rirephead">'
    + '<div class="rirepgrade"><b>' + grade + '</b><span>' + hire + '</span></div>'
    + '<div class="rirepv">'
    + '<span class="rirepbadge">面试报告</span>'
    + '<h3>' + headline + '</h3>'
    + '<p>委员会结论 · ' + vote + '</p>'
    + '</div></div>';

  html += '<section class="rirepsec"><h4>6 维评估</h4><div class="riradar">'
    + (radar.length ? radar.map((d, ix) => {
      let score = Number(d && d.score);
      if (!isFinite(score)) score = 0;
      score = Math.max(0, Math.min(100, Math.round(score)));
      return '<div class="rirow">'
        + '<span class="rinum">' + ('0' + (ix + 1)).slice(-2) + '</span>'
        + '<div class="riname"><b>' + esc(d && d.dimension ? d.dimension : '维度') + '</b>'
        + '<span>' + esc(d && d.diagnosis ? d.diagnosis : '') + '</span></div>'
        + '<div class="ribar"><i style="width:' + score + '%"></i></div>'
        + '<span class="riscore">' + score + '</span>'
        + '</div>';
    }).join('') : '<p class="rirepempty">这份报告没有返回分项评估。</p>')
    + '</div></section>';

  const groups = [['immediate', '立刻要做'], ['practice', '专项练习'], ['reading', '阅读建议']];
  const planHTML = groups.map((g) => {
    const list = plan && Array.isArray(plan[g[0]]) ? plan[g[0]] : [];
    if (!list.length) return '';
    return '<div class="riplangroup"><h5>' + g[1] + '</h5><ul>'
      + list.map((item) => '<li>' + esc(item) + '</li>').join('')
      + '</ul></div>';
  }).join('');
  html += '<section class="rirepsec"><h4>下一步行动</h4><div class="riplan">'
    + (planHTML || '<p class="rirepempty">这份报告没有返回行动建议。</p>')
    + '</div></section>';

  html += '<div class="rirepfoot">'
    + '<button class="btn-ghost" type="button" data-riagain>再面一次</button>'
    + '<button class="btn-dark" type="button" data-riclose>关闭报告</button>'
    + '</div>';

  box.innerHTML = html;
  box.hidden = false;
  const dlg = $('#riDlg'); if (dlg) dlg.classList.add('reported');
  const chat = $('#riChat'); if (chat) chat.scrollTop = chat.scrollHeight;
  riPill('已出报告', 'done');
  riStatus('报告已生成 · 可以关闭弹窗或再来一场');
  riHint('报告只保存在这次弹窗里');
  if (box.scrollTop) box.scrollTop = 0;
}

function riEnsureSummary(run) {
  if (!riAlive(run) || run.summaryRequested) return;
  if (!run.sessionId) { riSetStatusSafe(run, '会话还没建立，暂时拿不到报告'); return; }
  run.summaryRequested = true;
  run.busy = true;
  run.ready = false;
  riSync();
  riPill('生成报告', 'wait');
  riSetStatusSafe(run, '正在汇总这场面试的回答…');
  riHint('报告生成中，关掉弹窗会中止');
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  window.LXR.interviewSummary(run.sessionId, 'zh', (ev) => {
    if (!riAlive(run) || !ev || typeof ev !== 'object') return;
    if (ev.done === true && ev.report) { riRenderReport(run, ev.report); return; }
    if (ev.done === true && ev.skipped) {
      run.busy = false;
      riSync();
      riPill('没有报告', 'wait');
      riSetStatusSafe(run, '这场的回答太少，暂时没有生成报告');
      return;
    }
    if (typeof ev.error === 'string' && ev.error) {
      run.busy = false;
      riSync();
      riPill('报告失败', 'err');
      riSetStatusSafe(run, '报告生成失败：' + ev.error);
      return;
    }
    if (ev.phase === 'writing') { riSetStatusSafe(run, '报告已开始生成，正在写评估…'); return; }
    if (typeof ev.content === 'string' && ev.content) {
      run.reportChars = (run.reportChars || 0) + ev.content.length;
      riSetStatusSafe(run, '正在写报告…（已收到 ' + run.reportChars + ' 字）');
    }
  }, ctrl ? { signal: ctrl.signal } : undefined).then(() => {
    if (!riAlive(run) || run.reportDone) return;
    run.busy = false;
    riSync();
    riPill('没有报告', 'wait');
    riSetStatusSafe(run, '报告流结束了，但没有收到完整报告，可以再点一次结束面试重试');
  }).catch((error) => {
    if (!riAlive(run) || (error && error.name === 'AbortError')) return;
    run.busy = false;
    riSync();
    riPill('报告失败', 'err');
    riSetStatusSafe(run, '报告生成失败：' + riErrorText(error), 'err');
  });
}

function riOnEvent(run, ev) {
  if (!riAlive(run) || !ev || typeof ev !== 'object') return;
  const type = ev.type || '';
  if (typeof ev.revision === 'number' && ev.revision >= 0) run.revision = ev.revision;

  if (type === 'session.ready' || (!run.sessionId && ev.sessionId)) {
    if (ev.sessionId) run.sessionId = Number(ev.sessionId);
    const sess = $('#riSession');
    if (sess) sess.textContent = run.sessionId ? '会话 #' + run.sessionId : '会话未建立';
    riPill('进行中', 'on');
    riSetStatusSafe(run, '会话已建立，面试官准备提问…');
    return;
  }

  if (type === 'turn.started') {
    run.qText = '';
    run.interviewerName = ev.interviewer && ev.interviewer.name ? String(ev.interviewer.name) : '面试官';
    run.streamP = riMsg('ai', '', run.interviewerName);
    riQuestion('正在组织问题…');
    riPill('提问中', '');
    riSetStatusSafe(run, '面试官正在提问…');
    riHint('等面试官把问题说完…');
    riSync();
    return;
  }

  if (type === 'interviewer.delta') {
    const content = typeof ev.content === 'string' ? ev.content : '';
    if (!content) return;
    if (!run.streamP) run.streamP = riMsg('ai', '', run.interviewerName || '面试官');
    run.qText = (run.qText || '') + content;
    run.streamP.textContent = run.qText;
    riQuestion(run.qText);
    riScroll();
    return;
  }

  if (type === 'turn.completed') {
    if (run.completed || run.summaryRequested) { riSync(); return; }
    run.busy = false;
    run.ready = true;
    if (run.qText) riQuestion(run.qText);
    riPill('等你回答', 'wait');
    riSetStatusSafe(run, kindLabel(run.kind));
    riHint('Ctrl + Enter 发送 · 随时可以结束面试');
    riSync();
    return;
  }

  if (type === 'round.ended') {
    const round = Number(ev.round) || RI_ROUNDS;
    run.ready = false;
    run.busy = false;
    riSync();
    if (round >= RI_ROUNDS) {
      riPill('已结束', 'done');
      riEnsureSummary(run);
    } else {
      riSetStatusSafe(run, '第 ' + round + ' 轮结束，准备进入下一轮…');
    }
    return;
  }

  if (type === 'session.completed') {
    run.completed = true;
    run.ready = false;
    run.busy = false;
    riSync();
    riPill('已结束', 'done');
    riSetStatusSafe(run, '面试已结束，正在生成报告…');
    riEnsureSummary(run);
    return;
  }

  if (type === 'error') {
    run.busy = false;
    run.ready = false;
    riSync();
    let message = typeof ev.error === 'string' && ev.error ? ev.error : '面试服务返回了错误';
    if (ev.code) message += '（' + ev.code + '）';
    riPill('出错', 'err');
    riSetStatusSafe(run, message);
    riMsg('sys', message);
    riHint(ev.retryable ? '可以再试一次' : '可以先关闭弹窗，稍后再试');
  }
}

function riFail(run, error, kind) {
  if (!riAlive(run)) return;
  run.busy = false;
  run.ready = false;
  const status = error && error.status;
  if (kind === 'end' && status === 409 && run.sessionId) { riEnsureSummary(run); return; }
  const message = riErrorText(error);
  riSync();
  if (kind === 'open' && riHardFail(error)) {
    closeRealInterview();
    toast(message);
    return;
  }
  riPill('出错', 'err');
  riStatus(message, 'err');
  riHint('可以关掉重开，或再试一次');
  riMsg('sys', message);
}

function riStartChat(run, kind, payload) {
  if (!riAlive(run)) return;
  run.busy = true;
  run.ready = false;
  run.kind = kind;
  riSync();
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  if (kind === 'open') {
    riPill('开场', '');
    riStatus('面试官正在准备第一个问题…');
  } else if (kind === 'end') {
    riPill('收尾', '');
    riStatus('正在请面试官收尾…');
  } else {
    riPill('回答中', '');
    riStatus('面试官正在读你的回答…');
  }
  riHint('等面试官说完再作答');
  window.LXR.interviewChat(payload, (ev) => { riOnEvent(run, ev); }, ctrl ? { signal: ctrl.signal } : undefined)
    .then(() => {
      if (!riAlive(run)) return;
      run.busy = false;
      riSync();
      if (kind === 'end' && !run.summaryRequested) riEnsureSummary(run);
      else if (!run.ready && !run.completed && !run.summaryRequested && !run.ended) {
        riSetStatusSafe(run, '这一轮流式返回结束了，但没收到完整问题，可以点「发送回答」前先关掉重开');
      }
    })
    .catch((error) => {
      if (!riAlive(run) || (error && error.name === 'AbortError')) return;
      riFail(run, error, kind);
    });
}

export function renderMockRunner(j, head) {
  const box = $('#mockRunner');
  if (!box) return;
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

export function closeRealInterview() {
  if (!ri) return;
  const run = ri;
  ri = null;
  run.closed = true;
  (run.aborts || []).forEach((ctrl) => { try { ctrl.abort(); } catch (e) {} });
  const mask = $('#riMask'); if (mask) mask.classList.remove('on');
  const dlg = $('#riDlg'); if (dlg) dlg.classList.remove('reported');
  const rep = $('#riRep'); if (rep) { rep.hidden = true; rep.innerHTML = ''; }
  document.body.style.overflow = '';
}

export function openRealInterview(k) {
  const j = findJob(k);
  if (!j) { toast('找不到这个岗位，刷新后再试'); return; }
  const resumeId = realResumeId();
  if (!resumeId) { toast('真实 AI 面试需要一份已解析的真实简历'); return; }
  if (!window.LXR || !window.LXR.interviewChat) { toast('真实面试接口还没加载，刷新后再试'); return; }
  if (ri) closeRealInterview();

  const runId = (riSeq += 1);
  const run = {
    id: runId, j, k, resumeId: Number(resumeId), jobId: Number(j.id) || 0,
    sessionId: null, revision: 0, ready: false, busy: false, ended: false,
    completed: false, summaryRequested: false, closed: false, reportDone: false,
    kind: 'open', qText: '', streamP: null, aborts: [],
  };
  ri = run;

  const tile = $('#riTile'); if (tile) tile.textContent = j.i || '?';
  const title = $('#riTitle'); if (title) title.textContent = j.title || '未命名岗位';
  const sub = $('#riSub'); if (sub) sub.textContent = (j.c || '') + (j.city ? ' · ' + j.city : '');
  const chat = $('#riChat'); if (chat) chat.innerHTML = '';
  const text = $('#riText'); if (text) { text.value = ''; text.disabled = true; }
  const rep = $('#riRep'); if (rep) { rep.hidden = true; rep.innerHTML = ''; }
  const dlg = $('#riDlg'); if (dlg) dlg.classList.remove('reported');
  const sess = $('#riSession'); if (sess) sess.textContent = '会话未建立';

  riQuestion('正在联系面试官…');
  riPill('连接中', '');
  riStatus('正在建立面试会话…');
  riHint('等面试官把问题说完…');
  riSync();
  $('#riMask').classList.add('on');
  document.body.style.overflow = 'hidden';

  riMsg('sys', '已按「' + (j.title || '这个岗位') + '」和你的真实简历发起面试，共 ' + RI_ROUNDS + ' 轮 · 文字作答。');
  riStartChat(run, 'open', {
    sessionId: null,
    inputSource: 'system',
    jobId: run.jobId,
    resumeId: run.resumeId,
    language: 'zh',
    mode: 'single',
    totalRounds: RI_ROUNDS,
    targetCompany: j.c || '',
    practiceMode: 'fresh',
    evaluationMode: 'dual',
  });
}

export function sendRealAnswer() {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.busy) { toast('面试官还在说话，等这句说完再发'); return; }
  if (!run.sessionId) { toast('会话还没建立，稍等一下'); return; }
  if (run.ended || run.completed || run.summaryRequested) { toast('这场面试已经结束'); return; }
  if (!run.ready) { toast('等面试官把问题说完再回答'); return; }
  const box = $('#riText');
  let answer = box ? String(box.value || '').trim() : '';
  if (!answer) { toast('先写一点回答再发送'); if (box) box.focus(); return; }
  if (answer.length > 4000) answer = answer.slice(0, 4000);
  riMsg('me', answer);
  if (box) box.value = '';
  run.ready = false;
  riStartChat(run, 'answer', {
    sessionId: run.sessionId,
    revision: run.revision,
    inputSource: 'typed',
    answer,
    clientRequestId: riRand(),
    jobId: run.jobId,
    resumeId: run.resumeId,
    language: 'zh',
    mode: 'single',
    totalRounds: RI_ROUNDS,
  });
}

export function endRealInterview() {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.ended || run.completed || run.summaryRequested) {
    if (run.sessionId) riEnsureSummary(run);
    else closeRealInterview();
    return;
  }
  if (run.busy) { toast('面试官还在说话，等这句说完再结束'); return; }
  run.ended = true;
  run.ready = false;
  riSync();
  riMsg('sys', '你结束了这场面试。');
  if (!run.sessionId) { closeRealInterview(); return; }
  riStartChat(run, 'end', {
    sessionId: run.sessionId,
    revision: run.revision,
    inputSource: 'typed',
    clientRequestId: riRand(),
    jobId: run.jobId,
    resumeId: run.resumeId,
    language: 'zh',
    mode: 'single',
    totalRounds: RI_ROUNDS,
    endInterview: true,
  });
}
