// Full-duplex Audio-Visual AI Mock Interview runner: turn-plan + SSE chat, WS/HTTP ASR & TTS,
// instant interrupt, Gauntlet round switching, SVG radar report, history replay, and cleanup.
import { realResumeId, confirmedResumeId, findJob } from './state.js';
import { $, key, esc, toast } from './ui.js';
import { markJobDone } from './queue.js';
import { createAudioController } from './mock-audio.js';
import { riErrorText, mountReportIntoDialog } from './mock-report.js';
import { refreshMockHistory, stopPreflightMedia } from './mock-setup.js';

let ri = null;
let riSeq = 0;

export function getRealInterview() { return ri; }
function riAlive(run) { return !!ri && !!run && ri.id === run.id && !run.closed; }
function riRand() { return 'web-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function riPill(t, tone) { const el = $('#riPill'); if (el) { el.textContent = t; el.className = 'ripill' + (tone ? ' ' + tone : ''); } }
function riStatus(t, tone) { const el = $('#riStatus'); if (el) { el.textContent = t; el.className = 'ristatus' + (tone ? ' ' + tone : ''); } }
function riHint(t) { const el = $('#riHint'); if (el) el.textContent = t; }
function riQuestion(t) { const el = $('#riQ'); if (el) el.textContent = t || '正在联系面试官…'; }
function riScroll() { const b = $('#riChat'); if (b) b.scrollTop = b.scrollHeight; }
function riSetStatusSafe(run, text, tone) { if (riAlive(run)) riStatus(text, tone); }

function riMsg(role, text, who) {
  const box = $('#riChat'); if (!box) return null;
  const el = document.createElement('div');
  el.className = 'ribubble ' + role;
  const label = document.createElement('span');
  label.className = 'riwho';
  label.textContent = who || (role === 'ai' ? '面试官' : role === 'me' ? '你' : '系统');
  const p = document.createElement('p');
  p.textContent = text || '';
  el.appendChild(label); el.appendChild(p); box.appendChild(el); riScroll();
  return p;
}

function riSync() {
  if (!ri) return;
  const run = ri;
  const active = !run.ended && !run.completed && !run.summaryRequested && !!run.sessionId;
  const canAnswer = !!(run.ready && !run.busy && active && !run.awaitingNextRound);
  const send = $('#riSend'), text = $('#riText'), end = $('#riEnd');
  const commit = $('#riVoiceCommit'), intr = $('#riInterrupt'), mute = $('#riMuteBtn'), nxt = $('#riNextRound');
  if (send) send.disabled = !canAnswer;
  if (text) text.disabled = !canAnswer;
  if (end) end.disabled = !run.sessionId || run.ended || run.summaryRequested;
  if (commit) commit.disabled = !canAnswer;
  if (intr) intr.hidden = !run.speaking;
  if (mute) mute.disabled = !run.audioReady;
  if (nxt) nxt.hidden = !run.awaitingNextRound;
  const rndEl = $('#riRoundPill');
  if (rndEl) rndEl.textContent = '第 ' + (run.currentRound || 1) + '/' + (run.totalRounds || 1) + ' 轮';
  const modeEl = $('#riVoicePill');
  if (modeEl) modeEl.textContent = run.audioReady ? (run.voiceMode === 'asr_fallback' ? '标准语音降级' : '实时双工语音') : '文字模式';
}

function updateLiveSubtitle(confirmed, draft) {
  const box = $('#riAsrLive'); if (!box) return;
  const full = [confirmed, draft].filter(Boolean).join(' ').trim();
  box.textContent = full || (ri && ri.audioReady ? '语音监听中，请直接开口作答（或使用下方文字框）…' : '语音暂未启用，可使用文字作答');
  const tb = $('#riText');
  if (tb && full && document.activeElement !== tb) tb.value = full;
}

function showReportUI(run, report, isHistory) {
  run.reportData = report; run.busy = false; run.reportDone = true;
  if (run.k) markJobDone('mock', run.k, '面试报告已生成');
  if (run.audio) run.audio.cancelTts();
  riSync();
  mountReportIntoDialog(run, report, isHistory, () => {
    riPill('已出报告', 'done');
    riSetStatusSafe(run, isHistory ? '历史面试报告 · 支持回看与提交真实度反馈' : '报告已生成 · 可查看六维雷达与提交真实度反馈');
    if (!isHistory) refreshMockHistory();
  });
}

function riEnsureSummary(run) {
  if (!riAlive(run) || run.summaryRequested) return;
  if (!run.sessionId) { riSetStatusSafe(run, '会话还没建立，无法生成报告'); return; }
  run.summaryRequested = true; run.busy = true; run.ready = false;
  if (run.audio) run.audio.cancelTts();
  riSync(); riPill('生成报告', 'wait'); riSetStatusSafe(run, '正在生成多维雷达评估报告…');
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  window.LXR.interviewSummary(run.sessionId, run.language || 'zh', (ev) => {
    if (!riAlive(run) || !ev || typeof ev !== 'object') return;
    if (ev.done === true && ev.report) { showReportUI(run, ev.report, false); return; }
    if (ev.done === true && ev.skipped) { run.busy = false; riSync(); riPill('未生成', 'wait'); riSetStatusSafe(run, '本次有效作答过少，暂未生成报告'); return; }
    if (typeof ev.error === 'string' && ev.error) { run.busy = false; riSync(); riPill('报告失败', 'err'); riSetStatusSafe(run, '报告生成失败：' + ev.error, 'err'); return; }
    if (ev.phase === 'writing') riSetStatusSafe(run, '正在撰写多维评估与行动计划…');
  }, ctrl ? { signal: ctrl.signal } : undefined).catch((err) => {
    if (!riAlive(run) || (err && err.name === 'AbortError')) return;
    run.busy = false; riSync(); riPill('报告失败', 'err'); riSetStatusSafe(run, '报告生成失败：' + riErrorText(err), 'err');
  });
}

function maybeInitRoomAudio(run) {
  if (!riAlive(run) || run.audioInited || !run.audio || !run.sessionId) return;
  run.audioInited = true;
  if (run.camEnabled) {
    const vid = $('#riCamVideo'), wrap = $('#riCamWrap');
    run.audio.startCamera(vid).then((ok) => { if (wrap) wrap.hidden = !ok; }).catch(() => { if (wrap) wrap.hidden = true; });
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { run.audioReady = false; riSync(); return; }
  run.audio.initAsr({ sid: run.sessionId, lang: run.language || 'zh' }).then((mode) => {
    if (!riAlive(run)) return;
    run.audioReady = true; run.voiceMode = mode; riSync();
  }).catch(() => { if (!riAlive(run)) return; run.audioReady = false; riSync(); });
}

function riOnEvent(run, ev) {
  if (!riAlive(run) || !ev || typeof ev !== 'object') return;
  const type = ev.type || '';
  if (typeof ev.revision === 'number' && ev.revision >= 0) run.revision = ev.revision;

  if (type === 'session.ready' || (!run.sessionId && ev.sessionId)) {
    if (ev.sessionId) run.sessionId = Number(ev.sessionId);
    const sess = $('#riSession'); if (sess) sess.textContent = run.sessionId ? '会话 #' + run.sessionId : '会话未建立';
    riPill('进行中', 'on'); riSetStatusSafe(run, '会话已建立，面试官准备开场…'); maybeInitRoomAudio(run); return;
  }
  if (type === 'turn.started') {
    run.qText = ''; run.awaitingNextRound = false;
    if (ev.round) run.currentRound = Number(ev.round);
    run.interviewer = ev.interviewer || {};
    run.interviewerName = run.interviewer.name ? String(run.interviewer.name) : '面试官';
    run.streamP = riMsg('ai', '', run.interviewerName);
    riQuestion('面试官正在提问…'); riPill('提问中', ''); riSetStatusSafe(run, run.interviewerName + ' 正在提问…'); riSync(); return;
  }
  if (type === 'interviewer.delta') {
    const content = typeof ev.content === 'string' ? ev.content : '';
    if (!content) return;
    if (!run.streamP) run.streamP = riMsg('ai', '', run.interviewerName || '面试官');
    run.qText = (run.qText || '') + content; run.streamP.textContent = run.qText;
    riQuestion(run.qText); riScroll(); return;
  }
  if (type === 'turn.completed') {
    if (run.completed || run.summaryRequested) { riSync(); return; }
    run.busy = false; run.ready = true;
    if (run.qText) { riQuestion(run.qText); run.messages.push({ role: 'interviewer', interviewerName: run.interviewerName, content: run.qText }); }
    riPill('等你回答', 'wait');
    riSetStatusSafe(run, run.audioReady ? '请直接开口作答，说完点击「提交语音回答」或打字提交' : '轮到你作答');
    riHint(run.audioReady ? '支持随时打断 · 实时字幕 80ms 同步' : 'Ctrl + Enter 发送');
    riSync();
    if (run.audio) {
      if (run.qText) {
        run.audio.speakTts({
          sid: run.sessionId, text: run.qText, lang: run.language || 'zh',
          speaker: run.interviewer && run.interviewer.voiceSpeaker, speechRate: run.interviewer && run.interviewer.speechRate,
        }).then(() => { if (riAlive(run) && run.ready && run.audioReady) run.audio.startListening(); });
      } else if (run.audioReady) run.audio.startListening();
    }
    return;
  }
  if (type === 'round.ended') {
    const round = Number(ev.round) || run.currentRound || 1;
    run.currentRound = round; run.ready = false; run.busy = false;
    if (round >= (run.totalRounds || 1)) { riSync(); riPill('已结束', 'done'); riEnsureSummary(run); }
    else { run.awaitingNextRound = true; riSync(); riPill('本轮结束', 'wait'); riSetStatusSafe(run, '第 ' + round + ' 轮已结束，点击「进入下一轮」继续 Gauntlet 面试'); }
    return;
  }
  if (type === 'session.completed') {
    run.completed = true; run.ready = false; run.busy = false; riSync();
    riPill('已结束', 'done'); riSetStatusSafe(run, '面试已结束，正在整理最终评估…'); riEnsureSummary(run); return;
  }
  if (type === 'error') {
    run.busy = false; run.ready = false; riSync();
    const message = (typeof ev.error === 'string' && ev.error ? ev.error : '面试服务返回错误') + (ev.code ? '（' + ev.code + '）' : '');
    riPill('出错', 'err'); riSetStatusSafe(run, message, 'err'); riMsg('sys', message);
  }
}

function riStartChat(run, kind, payload) {
  if (!riAlive(run)) return;
  run.busy = true; run.ready = false; run.kind = kind; riSync();
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  riPill(kind === 'open' ? '开场' : kind === 'next_round' ? '切轮中' : kind === 'end' ? '收尾' : '思考中', '');
  riStatus(kind === 'open' ? '正在准备开场问题…' : kind === 'next_round' ? '正在切换下一轮面试官…' : kind === 'end' ? '正在收尾面试…' : '面试官正在分析你的回答并规划追问…');
  window.LXR.interviewChat(payload, (ev) => riOnEvent(run, ev), ctrl ? { signal: ctrl.signal } : undefined)
    .then(() => { if (!riAlive(run)) return; run.busy = false; riSync(); if (kind === 'end' && !run.summaryRequested) riEnsureSummary(run); })
    .catch((err) => {
      if (!riAlive(run) || (err && err.name === 'AbortError')) return;
      run.busy = false; run.ready = false; riSync();
      if (kind === 'end' && err && err.status === 409 && run.sessionId) { riEnsureSummary(run); return; }
      const msg = riErrorText(err);
      if (kind === 'open' && err && (err.status === 402 || err.status === 403 || err.status >= 500)) { closeRealInterview(); toast(msg); return; }
      riPill('出错', 'err'); riStatus(msg, 'err'); riMsg('sys', msg);
    });
}

function launchRoom(cfg) {
  if (ri) closeRealInterview();
  stopPreflightMedia();
  const j = cfg.job || {};
  const run = {
    id: (riSeq += 1), j, k: cfg.k || '', resumeId: Number(cfg.resumeId), jobId: Number(j.id) || 0,
    mode: cfg.mode === 'gauntlet' ? 'gauntlet' : 'single',
    totalRounds: cfg.mode === 'gauntlet' ? Math.max(2, Number(cfg.totalRounds) || 2) : 1,
    currentRound: 1, language: cfg.language === 'en' ? 'en' : 'zh',
    interviewType: cfg.interviewType || 'mixed', camEnabled: Boolean(cfg.camEnabled),
    sessionId: null, revision: 0, ready: false, busy: false, speaking: false,
    audioReady: false, audioInited: false, voiceMode: 'realtime',
    awaitingNextRound: false, ended: false, completed: false, summaryRequested: false,
    closed: false, reportDone: false, qText: '', streamP: null, aborts: [], messages: [],
  };
  run.audio = createAudioController({
    onSubtitle: updateLiveSubtitle,
    onModeChange: (m, reason) => { if (!riAlive(run)) return; run.voiceMode = m; riSync(); if (reason && m === 'asr_fallback') toast(reason); },
    onSpeakingChange: (sp) => { if (riAlive(run)) { run.speaking = sp; riSync(); } },
    onLevel: (lv) => { const bar = $('#riMicBar'); if (bar) bar.style.width = Math.max(4, lv) + '%'; },
  });
  ri = run;

  $('#riTile').textContent = j.i || String(j.company || j.c || 'A').charAt(0).toUpperCase();
  $('#riTitle').textContent = j.title || '模拟面试';
  $('#riSub').textContent = (j.c || j.company || '') + (j.city ? ' · ' + j.city : '');
  $('#riChat').innerHTML = ''; $('#riText').value = '';
  $('#riRep').hidden = true; $('#riRep').innerHTML = '';
  $('#riDlg').classList.remove('reported');
  $('#riSession').textContent = '会话未建立';
  const wrap = $('#riCamWrap'); if (wrap) wrap.hidden = !run.camEnabled;
  updateLiveSubtitle('', ''); riQuestion('正在联系面试官…'); riPill('连接中', '');
  riStatus('正在建立全真面试会话…'); riSync();
  $('#riMask').classList.add('on');
  document.body.style.overflow = 'hidden';

  riMsg('sys', '已按「' + (j.title || '目标岗位') + '」发起 ' + (run.mode === 'gauntlet' ? run.totalRounds + ' 轮 Gauntlet' : '单轮专项') + ' 模拟面试。');
  riStartChat(run, 'open', {
    sessionId: null, inputSource: 'system', jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds,
    interviewType: run.interviewType, targetCompany: j.c || j.company || '',
    practiceMode: 'fresh', evaluationMode: 'dual',
  });
}

export function renderMockRunner(j, head) {
  const box = $('#mockRunner'); if (!box) return;
  const resumeId = confirmedResumeId() || realResumeId();
  box.innerHTML = head + '<div class="meter"><div class="mrow"><span>全真 AI Mock</span><b class="num" style="font-size:16px">实时语音 + 雷达报告</b></div></div>'
    + (resumeId
      ? '<div class="ractions"><button class="btn-dark" data-ristart="' + esc(key(j)) + '">进入全真面试间</button><button class="btn-ghost" data-back="mock">返回备场台</button></div>'
      : '<div class="rsec"><h4>请先确认一份简历后再开始</h4><div class="ractions"><button class="btn-lime" data-go="resume">去简历页</button><button class="btn-ghost" data-back="mock">返回列表</button></div></div>');
}

export function startConfiguredMock(cfg) { launchRoom(cfg); }

export function openRealInterview(k) {
  const j = findJob(k), resumeId = confirmedResumeId() || realResumeId();
  if (!j || !resumeId) { toast('需要已选岗位和已确认的简历'); return; }
  launchRoom({ resumeId, job: j, k, mode: 'single', totalRounds: 1, language: 'zh', interviewType: 'mixed', camEnabled: false });
}

export function openHistoryInterview(id) {
  if (!window.LXR || typeof window.LXR.dashboardInterviewDetail !== 'function') return;
  if (ri) closeRealInterview();
  const run = { id: (riSeq += 1), sessionId: Number(id), closed: false, aborts: [], messages: [], reportDone: false };
  ri = run;
  $('#riTile').textContent = 'R'; $('#riTitle').textContent = '历史面试报告';
  $('#riSub').textContent = '记录 #' + id; $('#riSession').textContent = '会话 #' + id;
  $('#riMask').classList.add('on'); $('#riDlg').classList.add('reported');
  const rep = $('#riRep'); rep.hidden = false; rep.innerHTML = '<div class="rirepsec">正在加载历史报告…</div>';
  document.body.style.overflow = 'hidden';
  window.LXR.dashboardInterviewDetail(id).then((res) => {
    if (!riAlive(run)) return;
    const iv = res && res.interview ? res.interview : {};
    $('#riTitle').textContent = (iv.target_company || '模拟面试') + ' · 历史评估';
    run.messages = Array.isArray(iv.messages) ? iv.messages : [];
    showReportUI(run, iv.report || {}, true);
  }).catch((err) => {
    if (!riAlive(run)) return;
    rep.innerHTML = '<div class="rirepsec"><p class="rirepempty">' + esc(riErrorText(err)) + '</p><button class="btn-dark" data-riclose>关闭</button></div>';
  });
}

export function closeRealInterview() {
  if (!ri) return;
  const run = ri; ri = null; run.closed = true;
  if (run.audio) try { run.audio.dispose(); } catch (e) {}
  (run.aborts || []).forEach((c) => { try { c.abort(); } catch (e) {} });
  const mask = $('#riMask'); if (mask) mask.classList.remove('on');
  const dlg = $('#riDlg'); if (dlg) dlg.classList.remove('reported');
  const rep = $('#riRep'); if (rep) { rep.hidden = true; rep.innerHTML = ''; }
  document.body.style.overflow = '';
}

export async function sendRealAnswer(overrideText, overrideSource) {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.busy || !run.sessionId || !run.ready || run.ended || run.completed || run.summaryRequested) return;
  const box = $('#riText');
  let answer = String(overrideText !== undefined ? overrideText : (box ? box.value : '')).trim();
  if (!answer) { toast('请先开口或输入一点回答内容'); return; }
  if (answer.length > 4000) answer = answer.slice(0, 4000);
  if (run.audio) run.audio.cancelTts();
  riMsg('me', answer); run.messages.push({ role: 'candidate', content: answer });
  if (box) box.value = ''; updateLiveSubtitle('', '');
  run.ready = false; run.busy = true; riSync();

  let plan = null, planToken = null;
  if (window.LXR && typeof window.LXR.interviewTurnPlan === 'function') {
    try {
      const tp = await window.LXR.interviewTurnPlan(run.sessionId, run.revision, answer);
      if (tp && tp.plan && tp.token) { plan = tp.plan; planToken = tp.token; }
    } catch (e) {}
  }
  const payload = {
    sessionId: run.sessionId, revision: run.revision, inputSource: overrideSource || 'typed',
    answer, clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds,
  };
  if (plan && planToken) { payload.turnPlan = plan; payload.turnPlanToken = planToken; }
  riStartChat(run, 'answer', payload);
}

export async function commitVoiceAnswer() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  try {
    const res = await ri.audio.finishListeningAndCollect();
    const tb = $('#riText');
    const txt = (res && res.text) || (tb ? String(tb.value || '').trim() : '');
    if (!txt) { toast('没有识别到有效语音，可再说一遍或改用文字提交'); ri.audio.startListening(); return; }
    await sendRealAnswer(txt, (res && res.source) || 'asr');
  } catch (err) { toast(riErrorText(err)); }
}

export function interruptInterviewer() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  ri.audio.cancelTts(); ri.speaking = false;
  if (ri.ready && ri.audioReady) ri.audio.startListening();
  riSync(); toast('已打断面试官，现在可以作答');
}

export function toggleMockMute() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  const muted = ri.audio.toggleMute(), btn = $('#riMuteBtn');
  if (btn) btn.textContent = muted ? '恢复麦克风' : '静音';
}

export function nextGauntletRound() {
  if (!ri || !riAlive(ri) || !ri.awaitingNextRound) return;
  const run = ri; run.awaitingNextRound = false;
  riStartChat(run, 'next_round', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'system',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, switchNext: true,
  });
}

export function endRealInterview() {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.audio) run.audio.cancelTts();
  if (run.ended || run.completed || run.summaryRequested) { if (run.sessionId) riEnsureSummary(run); else closeRealInterview(); return; }
  if (run.busy) { toast('请等待当前回合响应后再结束'); return; }
  run.ended = true; run.ready = false; riSync(); riMsg('sys', '你主动结束了本次模拟面试。');
  if (!run.sessionId) { closeRealInterview(); return; }
  riStartChat(run, 'end', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'system',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, endInterview: true,
  });
}
