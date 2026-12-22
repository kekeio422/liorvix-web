// Full-duplex Audio-Visual AI Mock Interview runner: turn-plan + SSE chat, WS/HTTP ASR & TTS,
// instant interrupt, Gauntlet round switching, SVG radar report, history replay, and cleanup.
import { realResumeId, confirmedResumeId, findJob } from './state.js';
import { $, key, esc, toast } from './ui.js';
import { markJobDone, qItemOf, resolveJobId } from './queue.js';
import { createAudioController, listAudioInputDevices, getPreferredMicDeviceId } from './mock-audio.js';
import { joinBilingualText } from './mock-pcm.js';
import {
  riErrorText,
  mountReportIntoDialog,
  mountSkippedSummaryIntoDialog,
  mountReportLoadingIntoDialog,
  mountReportErrorIntoDialog,
} from './mock-report.js';
import { refreshMockHistory, stopPreflightMedia } from './mock-setup.js';

let ri = null;
let riSeq = 0;
let roomTimer = 0;
let waveRaf = 0;
let resumableSession = null;

const SKIP_MARKERS = new Set(['（跳过本题）', '(Skipped this question)']);

function clearResumableIfMatches(sessionId) {
  if (resumableSession && Number(resumableSession.sessionId) === Number(sessionId)) {
    resumableSession = null;
    try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
  }
}

export function getResumableInterview() {
  return resumableSession;
}

export function discardSavedInterview() {
  if (!resumableSession) return;
  resumableSession = null;
  try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
}

function stopWaveCanvas() {
  if (waveRaf) {
    cancelAnimationFrame(waveRaf);
    waveRaf = 0;
  }
}

// 经典 56 柱水平声波图（#C46A4A → #B5BEB0）：真实 TTS 频谱驱动，静音或未播放时回退自然波形
function startWaveCanvas(run) {
  stopWaveCanvas();
  const canvas = $('#riWaveCanvas');
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) return;
  const dataArr = new Uint8Array(64);
  const render = () => {
    if (!riAlive(run)) { waveRaf = 0; return; }
    waveRaf = requestAnimationFrame(render);
    const W = canvas.width || 560;
    const H = canvas.height || 128;
    ctx2d.clearRect(0, 0, W, H);
    let hasFreq = false;
    if (run.speaking && run.audio && typeof run.audio.getOutputFrequencyData === 'function') {
      hasFreq = run.audio.getOutputFrequencyData(dataArr);
      if (hasFreq) {
        let peak = 0;
        for (let k = 0; k < dataArr.length; k += 1) if (dataArr[k] > peak) peak = dataArr[k];
        if (peak < 4) hasFreq = false;
      }
    }
    const bars = 56;
    const gap = 3;
    const bw = (W - gap * (bars - 1)) / bars;
    const t = Date.now() / 1000;
    const grad = ctx2d.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#C46A4A');
    grad.addColorStop(1, '#B5BEB0');
    ctx2d.fillStyle = grad;
    for (let i = 0; i < bars; i += 1) {
      let amp;
      if (hasFreq) {
        const idx = Math.min(dataArr.length - 1, Math.floor(Math.pow(i / bars, 1.5) * dataArr.length));
        amp = Math.max(dataArr[idx] / 255, 0.05);
      } else if (run.speaking) {
        amp = 0.25 + 0.55 * Math.abs(Math.sin(t * 3.2 + i * 0.32)) * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 0.11));
      } else if (run.listening && !run.muted) {
        const lv = Math.min(1, Math.max(0.06, (run.micLevel || 0) / 100));
        amp = 0.06 + lv * 0.45 * Math.abs(Math.sin(t * 2.4 + i * 0.28));
      } else {
        amp = 0.05 + 0.015 * Math.sin(t * 1.5 + i * 0.4);
      }
      const h = Math.max(3, amp * H * 0.92);
      ctx2d.fillRect(i * (bw + gap), (H - h) / 2, bw, h);
    }
  };
  render();
}

export function getRealInterview() { return ri; }
function riAlive(run) { return !!ri && !!run && ri.id === run.id && !run.closed; }
function riRand() { return 'web-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function riPill(t, tone) { const el = $('#riPill'); if (el) { el.textContent = t; el.className = 'ripill' + (tone ? ' ' + tone : ''); } }
function riStatus(t, tone) { const el = $('#riStatus'); if (el) { el.textContent = t; el.className = 'ristatus' + (tone ? ' ' + tone : ''); } }
function riHint(t) { const el = $('#riHint'); if (el) el.textContent = t; }
function riQuestion(t) { const el = $('#riQ'); if (el) el.textContent = t || '正在联系面试官…'; }
function riScroll() { const b = $('#riChat'); if (b) b.scrollTop = b.scrollHeight; }
function riSetStatusSafe(run, text, tone) { if (riAlive(run)) riStatus(text, tone); }

/* ---------------------------------------------------------------- 面试间（二级界面）静态文案 */

const TYPE_LABEL = {
  mixed: '综合能力考查',
  technical: '技术深挖',
  behavioral: '行为面（BQ）',
  hr: 'HR 终面',
  case: '案例面试',
};
const DIM_PRESET = {
  mixed: [['结构化表达', 'Structure'], ['项目实证', 'Evidence'], ['岗位匹配', 'Fit']],
  technical: [['技术深度', 'Depth'], ['系统设计', 'Architecture'], ['工程实践', 'Optimization']],
  behavioral: [['行为结构', 'STAR'], ['协作影响', 'Impact'], ['复盘反思', 'Reflection']],
  hr: [['动机匹配', 'Motivation'], ['稳定性', 'Stability'], ['沟通表达', 'Communication']],
  case: [['问题拆解', 'MECE'], ['商业假设', 'Hypothesis'], ['量化推演', 'Sizing']],
};
const REGION_LABEL = { us: '美国', uk: '英国', sg: '新加坡', cn: '国内', ca: '加拿大', au: '澳洲', hk: '香港' };

function fmtClock(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return ('0' + Math.floor(sec / 60)).slice(-2) + ':' + ('0' + (sec % 60)).slice(-2);
}

function roomElapsed(run) {
  return (run.elapsedBase || 0) + (run.timerResumedAt ? Date.now() - run.timerResumedAt : 0);
}

function paintRoomClock(run) {
  const el = $('#rirTimer');
  if (el) el.textContent = fmtClock(roomElapsed(run));
}

function startRoomClock(run) {
  stopRoomClock();
  stopWaveCanvas();
  run.elapsedBase = 0;
  run.timerResumedAt = Date.now();
  paintRoomClock(run);
  roomTimer = window.setInterval(() => { if (ri && !ri.closed && !ri.paused) paintRoomClock(ri); }, 1000);
}

function stopRoomClock() {
  if (roomTimer) { window.clearInterval(roomTimer); roomTimer = 0; }
}

function resumeLabelOf(run) {
  const items = (window.LXR && Array.isArray(window.LXR.resumeItems)) ? window.LXR.resumeItems : [];
  const hit = items.find((it) => it && String(it.realId) === String(run.resumeId));
  if (hit) return hit.name || hit.file_name || ('简历 #' + run.resumeId);
  return run.resumeName || ('简历 #' + run.resumeId);
}

function focusDimsOf(run) {
  const dna = Array.isArray(run.focusAreas) ? run.focusAreas.filter(Boolean) : [];
  if (dna.length) return dna.slice(0, 4).map((name) => ({ name: String(name), hint: '' }));
  const preset = DIM_PRESET[run.interviewType] || DIM_PRESET.mixed;
  return preset.map(([name, hint]) => ({ name, hint }));
}

function resumeTagsOf(run) {
  const items = (window.LXR && Array.isArray(window.LXR.resumeItems)) ? window.LXR.resumeItems : [];
  const hit = items.find((it) => it && String(it.realId) === String(run.resumeId));
  const tags = [];
  const match = (hit && hit.match) || {};
  (Array.isArray(match.roles) ? match.roles : []).slice(0, 2).forEach((r) => { if (r) tags.push(String(r)); });
  const regions = (Array.isArray(match.regions) ? match.regions : []).slice(0, 2)
    .map((code) => REGION_LABEL[String(code || '').toLowerCase()] || String(code || ''))
    .filter(Boolean);
  if (regions.length) tags.push(regions.join(' / '));
  return tags;
}

function roomAgentText(run) {
  if (run.summaryRequested) return '正在生成评估报告…';
  if (run.completed || run.ended) return '面试已结束';
  if (run.paused) return '面试已暂停';
  if (!run.sessionId) return '正在连接 AI 面试官…';
  if (run.speaking) return '正在提问中…';
  if (run.busy) return '正在分析你的回答…';
  if (run.ready) return run.listening ? '正在听你作答…' : '等待你的回答…';
  return '正在准备下一个问题…';
}

function roomTipText(run) {
  if (run.summaryRequested) return '报告生成中：可以先去积分页看看本场消耗，报告出来会直接跳到评估页。';
  if (run.completed || run.ended) return '面试已结束：报告里的六维雷达和复盘建议，建议针对最低的两项各补练 1 题。';
  if (run.paused) return '已暂停：计时停止、麦克风不再上传。点「继续面试」回到刚才那一题。';
  if (!run.sessionId) return '正在建立全真会话：首次进入需要几秒，麦克风与语音通道会同时初始化。';
  if (run.speaking) return '面试官正在读题：想补充可以直接点「打断面试官」，或等读完再答。';
  if (run.busy) return '回答已提交：补充量化指标（时延、成本、准确率）能让追问更聚焦在你的强项。';
  if (run.listening) return '正在收音：说完后点「提交语音回答」，或按 Ctrl + Enter 用文字发送。';
  if (run.ready) return '建议先给结论，再用一个项目举证，最后说清取舍与结果——结构清晰比细节多更得分。';
  return '准备一个 90 秒自我介绍：背景 → 一个项目 → 与岗位的匹配点。';
}

function roomProgress(run) {
  const total = Math.max(1, Number(run.totalRounds) || 1);
  if (run.completed || run.ended || run.summaryRequested) return 100;
  const round = Math.min(Math.max(1, Number(run.currentRound) || 1), total);
  const within = run.answeredInRound ? 0.5 : 0;
  return Math.max(0, Math.min(100, Math.round(((round - 1 + within) / total) * 100)));
}

function paintRoomRounds(run) {
  const total = Math.max(1, Number(run.totalRounds) || 1);
  const round = Math.min(Math.max(1, Number(run.currentRound) || 1), total);
  const finished = Boolean(run.completed || run.ended || run.summaryRequested);
  const bars = $('#rirRoundBars');
  if (bars) {
    let html = '';
    for (let i = 1; i <= total; i += 1) {
      const cls = finished || i < round ? 'done' : i === round ? 'on' : '';
      html += '<span class="rir-rbar ' + cls + '"></span>';
    }
    bars.innerHTML = html;
  }
  const box = $('#rirRounds');
  if (!box) return;
  const rows = [];
  for (let i = 1; i <= total; i += 1) {
    const who = run.roundNames && run.roundNames[i] ? String(run.roundNames[i]) : '';
    const label = total === 1 ? (TYPE_LABEL[run.interviewType] || '单轮专项面试')
      : ('第 ' + i + ' 轮' + (who ? ' · ' + who : ''));
    const done = finished || i < round;
    const on = !done && i === round;
    let st = '待开始';
    if (done) st = '已完成';
    else if (on) st = run.speaking ? '正在提问' : run.ready ? '等待作答' : run.paused ? '已暂停' : '进行中';
    rows.push('<li class="' + (done ? 'done' : on ? 'on' : '') + '"><span class="n">' + i + '.</span>'
      + '<b>' + esc(label) + '</b><span class="st">' + esc(st) + '</span></li>');
  }
  box.innerHTML = rows.join('');
}

function paintRoomStatic(run) {
  const roundLine = $('#rirStageLine');
  if (roundLine) roundLine.textContent = TYPE_LABEL[run.interviewType] || '综合能力考查';
  const resumeEl = $('#rirResumeName');
  if (resumeEl) {
    const isAts = Boolean(run.optimizationId || run.resumeSourceKind === 'ats_optimized');
    const tag = run.resumeVersionTag || (isAts ? 'ATS 优化版' : '原始简历');
    resumeEl.innerHTML = esc(resumeLabelOf(run))
      + '<span class="rir-res-tag ' + (isAts ? 'is-ats' : 'is-orig') + '">' + esc(tag) + '</span>';
  }
  const cfgEl = $('#rirConfig');
  if (cfgEl) {
    cfgEl.textContent = [
      run.mode === 'gauntlet' ? (Math.max(2, Number(run.totalRounds) || 2) + ' 轮 Gauntlet') : '单轮专项',
      run.language === 'en' ? 'English' : '中文（普通话）',
      TYPE_LABEL[run.interviewType] || '综合能力考查',
    ].join(' · ');
  }
  const dims = $('#rirDims');
  if (dims) {
    dims.innerHTML = focusDimsOf(run).map((d) => (
      '<li><b>' + esc(d.name) + '</b>' + (d.hint ? '<em>（' + esc(d.hint) + '）</em>' : '') + '</li>'
    )).join('');
  }
  const tags = $('#rirTags');
  if (tags) {
    const list = resumeTagsOf(run);
    tags.innerHTML = list.length
      ? list.map((t) => '<span>' + esc(t) + '</span>').join('')
      : '<span class="rir-tagempty">简历画像未提供意向岗位/地区</span>';
  }
}

function paintRoom(run) {
  if (!run) return;
  const pct = roomProgress(run);
  const pctEl = $('#rirPct'); if (pctEl) pctEl.textContent = pct + '%';
  const fill = $('#rirProgFill'); if (fill) fill.style.width = pct + '%';
  const noteEl = $('#rirProgNote');
  if (noteEl) {
    const total = Math.max(1, Number(run.totalRounds) || 1);
    const round = Math.min(Math.max(1, Number(run.currentRound) || 1), total);
    const candMsgs = (Array.isArray(run.messages) ? run.messages : [])
      .filter((m) => m && (m.role === 'candidate' || m.role === 'user'));
    const skipped = candMsgs.filter((m) => SKIP_MARKERS.has(String(m.content || '').trim())).length;
    const answered = candMsgs.length - skipped;
    noteEl.textContent = '第 ' + round + '/' + total + ' 轮 · 已回答 ' + answered + ' 题'
      + (skipped > 0 ? '（跳过 ' + skipped + ' 题）' : '');
  }
  paintRoomRounds(run);
  const iv = run.interviewer || {};
  const ivName = run.interviewerName || 'AI 面试官';
  const ivCompany = String(iv.company || (run.j && (run.j.c || run.j.company)) || '').trim();
  const ivTitle = iv.title
    ? (run.language === 'en' ? (iv.title.en || iv.title.zh || '') : (iv.title.zh || iv.title.en || ''))
    : '';
  const topName = $('#riInterviewerTop'); if (topName) topName.textContent = ivName;
  const midName = $('#riInterviewerName'); if (midName) midName.textContent = ivName;
  const subWho = $('#riSubWho'); if (subWho) subWho.textContent = ivName;
  const badge = $('#riInterviewerBadge');
  if (badge) badge.textContent = [ivTitle, ivName, ivCompany].filter(Boolean).join(' · ') || '面试官';
  const agent = $('#rirAgent'); if (agent) agent.textContent = roomAgentText(run);
  const agentRow = agent && agent.parentElement ? agent.parentElement : null;
  if (agentRow) agentRow.classList.toggle('paused', Boolean(run.paused));
  const tip = $('#rirTip'); if (tip) tip.textContent = roomTipText(run);
  const tts = $('#rirTtsState');
  if (tts) tts.textContent = run.speaking ? 'SPEAKING' : run.audioReady ? 'ON' : 'OFF';
  const chatN = $('#rirChatN');
  const chat = $('#riChat');
  if (chatN && chat) chatN.textContent = String(chat.children.length);
  paintRoomClock(run);
}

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
  const canAnswer = !!(run.ready && !run.busy && !run.committing && active && !run.awaitingNextRound && !run.paused);
  const send = $('#riSend'), text = $('#riText'), end = $('#riEnd');
  const commit = $('#riVoiceCommit'), intr = $('#riInterrupt'), mute = $('#riMuteBtn'), nxt = $('#riNextRound');
  if (send) send.disabled = !canAnswer;
  if (text) text.disabled = !canAnswer;
  if (end) {
    end.disabled = !run.sessionId || (run.ended && run.reportDone) || run.summaryRequested;
    const endSpan = end.querySelector('span');
    if (endSpan) endSpan.textContent = (run.ended && !run.reportDone && !run.summaryRequested) ? '重试生成报告' : '结束面试';
  }
  if (commit) commit.disabled = (Boolean(run.textOnly) && !run.speaking) || (!canAnswer && !run.speaking);
  if (intr) intr.hidden = !run.speaking;
  if (mute) mute.disabled = !run.audioReady || Boolean(run.textOnly);
  const micSwitch = $('#riMicSwitchBtn');
  if (micSwitch) micSwitch.disabled = !run.audioReady || Boolean(run.textOnly);
  const camFoot = $('#riCamFoot');
  if (camFoot) camFoot.textContent = run.muted ? '你 · 已静音' : '你';
  const recBadge = $('#riRecBadge');
  if (recBadge) recBadge.hidden = !(run.listening && !run.muted && !run.paused);
  const camWrap = $('#riCamWrap'), camPh = $('#riCamPlaceholder');
  if (camWrap) camWrap.hidden = !run.camOn;
  if (camPh) camPh.hidden = Boolean(run.camOn);
  const camToggle = $('#rirCamToggle'), camToggleLbl = $('#rirCamToggleLabel');
  if (camToggle) camToggle.classList.toggle('on', Boolean(run.camOn));
  if (camToggleLbl) camToggleLbl.textContent = run.camOn ? '关闭摄像头' : '开启摄像头';
  if (nxt) nxt.hidden = !run.awaitingNextRound;
  const rndEl = $('#riRoundPill');
  if (rndEl) rndEl.textContent = '第 ' + (run.currentRound || 1) + '/' + (run.totalRounds || 1) + ' 轮';

  const modeEl = $('#riVoicePill');
  if (modeEl) {
    modeEl.textContent = !run.sessionId ? '正在建立会话'
      : run.paused ? '实时连接 · 已暂停'
        : run.textOnly ? '免麦连接 · 纯文字模式'
          : run.audioReady ? '实时连接 · ' + (run.voiceMode === 'asr_fallback' ? '标准语音' : '双工语音')
            : '实时连接 · 文字模式';
  }
  const conn = $('#rirConn');
  if (conn) {
    conn.classList.toggle('wait', !run.sessionId || Boolean(run.paused));
    conn.classList.toggle('err', Boolean(run.error));
  }

  const skip = $('#rirSkipBtn');
  if (skip) skip.disabled = !(canAnswer && run.sessionId);

  const pauseBtn = $('#rirPauseBtn');
  if (pauseBtn) {
    pauseBtn.disabled = !active;
    pauseBtn.classList.toggle('on', Boolean(run.paused));
    pauseBtn.setAttribute('aria-pressed', run.paused ? 'true' : 'false');
    const label = $('#rirPauseLabel');
    if (label) label.textContent = run.paused ? '继续面试' : '暂停面试';
  }

  const camBtn = $('#rirCamBtn');
  if (camBtn) {
    const label = $('#rirCamLabel');
    if (label) label.textContent = run.camOn ? '关闭摄像头' : '开启摄像头';
    camBtn.classList.toggle('on', Boolean(run.camOn));
    camBtn.setAttribute('aria-pressed', run.camOn ? 'true' : 'false');
  }

  if (commit) {
    commit.classList.toggle('listening', Boolean(run.listening && !run.muted));
    commit.classList.toggle('speaking', Boolean(run.speaking && !run.listening));
    commit.classList.toggle('busy', Boolean(run.busy || run.committing));
    const askLabel = $('#rirAskLabel');
    if (askLabel) {
      askLabel.textContent = run.committing ? '正在识别并提交…'
        : run.awaitingNextRound ? '本轮已结束 · 请点击下方「进入下一轮」'
          : run.busy ? '面试官思考中…'
            : run.speaking ? '面试官正在说话 · 点击按钮可随时打断'
              : run.textOnly ? '当前为免麦纯文字练习 · 请在下方输入框作答'
                : !run.audioReady ? '语音通道未就绪 · 可直接下方文字作答'
                  : run.muted ? '麦克风已静音 · 点击按钮解除静音并回答'
                    : run.listening ? '正在收音 · 点击红色按钮结束作答并提交'
                      : '点击按钮开始语音作答';
    }
  }

  paintRoom(run);
}

function refreshLiveSubtitle(run) {
  const cur = run || ri;
  if (cur && cur.audio && !cur.paused && !cur.speaking && typeof cur.audio.getTranscript === 'function') {
    const tr = cur.audio.getTranscript();
    if (tr && (tr.confirmedText || tr.draftText)) {
      updateLiveSubtitle(tr.confirmedText || '', tr.draftText || '');
      return;
    }
  }
  updateLiveSubtitle('', '');
}

function updateLiveSubtitle(confirmed, draft) {
  const box = $('#riAsrLive'); if (!box) return;
  const full = joinBilingualText(confirmed, draft);
  if (full) {
    if (ri) ri.noSignalWarn = false;
    box.textContent = full;
  } else if (!ri) {
    box.textContent = '';
  } else if (ri.paused) {
    box.textContent = '面试已暂停，点「继续面试」恢复收音';
  } else if (ri.muted) {
    box.textContent = '麦克风已静音，点下方「恢复麦克风」继续语音作答（也可直接打字发送）';
  } else if (ri.speaking) {
    box.textContent = '面试官正在提问，读完后自动开启收音（也可点「打断面试官」抢答）';
  } else if (ri.listening && ri.noSignalWarn) {
    box.textContent = '⚠️ 当前麦克风未检测到声音输入 — 请检查麦克风是否静音，或点下方「切换麦克风」换个收音设备';
  } else if (ri.listening) {
    box.textContent = '正在听你发言，请直接开口作答（说完点「提交语音回答」）…';
  } else if (ri.textOnly) {
    box.textContent = ri.speaking
      ? '面试官正在提问，也可随时在下方输入框准备回答…'
      : '当前为免麦纯文字练习模式 — 请直接在下方输入框作答（Enter 发送）';
  } else if (ri.audioReady) {
    box.textContent = ri.ready ? '点击「我要回答」开始语音作答，或直接在下方打字发送' : '实时语音已就绪，等待面试官提问…';
  } else {
    box.textContent = ri.audioInited ? '正在初始化麦克风与语音识别（也可先用下方文字作答）…' : '语音暂未启用，可使用文字作答';
  }
  const tb = $('#riText');
  if (tb && full && document.activeElement !== tb) {
    if (!tb.value || tb.value === (ri && ri.lastSyncedAsr)) {
      tb.value = full;
      if (ri) ri.lastSyncedAsr = full;
    }
  }
}

function showReportUI(run, report, isHistory) {
  run.reportData = report; run.busy = false; run.reportDone = true;
  clearResumableIfMatches(run.sessionId);
  if (run.k) markJobDone('mock', run.k, '面试报告已生成', { sessionId: run.sessionId, jobId: run.jobId });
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
  clearResumableIfMatches(run.sessionId);
  run.summaryRequested = true; run.busy = true; run.ready = false;
  if (run.timerResumedAt) { run.elapsedBase = roomElapsed(run); run.timerResumedAt = 0; }
  stopRoomClock();
  stopWaveCanvas();
  if (run.audio) run.audio.cancelTts();
  riSync(); riPill('生成报告', 'wait'); riSetStatusSafe(run, '正在生成多维雷达评估报告…');
  mountReportLoadingIntoDialog(run, '正在汇总你的逐轮回答、计算六维能力雷达并生成针对性行动建议…');
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  window.LXR.interviewSummary(run.sessionId, run.language || 'zh', (ev) => {
    if (!riAlive(run) || !ev || typeof ev !== 'object') return;
    if (ev.done === true && ev.report) {
      if (typeof ev.score === 'number') run.overallScore = ev.score;
      if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
      showReportUI(run, ev.report, Boolean(run.isHistory));
      return;
    }
    if (ev.done === true && ev.skipped) {
      run.busy = false;
      riSync();
      riPill('未生成', 'wait');
      riSetStatusSafe(run, '本次有效作答过少，暂未生成报告');
      if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
      mountSkippedSummaryIntoDialog(run);
      return;
    }
    if (typeof ev.error === 'string' && ev.error) {
      run.busy = false; run.summaryRequested = false; riSync();
      riPill('报告失败', 'err'); riSetStatusSafe(run, '报告生成失败：' + ev.error + '（可点击重试生成报告）', 'err');
      mountReportErrorIntoDialog(run, ev.error, () => riEnsureSummary(run));
      return;
    }
    if (ev.phase === 'writing') {
      riSetStatusSafe(run, '正在撰写多维评估与行动计划…');
      const loadMsg = $('#riRepLoadingMsg');
      if (loadMsg) loadMsg.textContent = '面试官委员会正在撰写多维评估、关键时刻回放与行动计划…';
    }
  }, ctrl ? { signal: ctrl.signal } : undefined).catch((err) => {
    if (!riAlive(run) || (err && err.name === 'AbortError')) return;
    if (err && err.status === 409 && err.code === 'REPORT_GENERATING' && (run.summaryRetryCount || 0) < 4) {
      run.summaryRetryCount = (run.summaryRetryCount || 0) + 1;
      window.setTimeout(() => {
        if (!riAlive(run)) return;
        run.summaryRequested = false;
        riEnsureSummary(run);
      }, 1500);
      return;
    }
    if (err && err.status === 409 && err.code !== 'REPORT_GENERATING' && !run.summaryForceEnded && window.LXR && typeof window.LXR.interviewChat === 'function') {
      run.summaryForceEnded = true;
      window.LXR.interviewChat({
        sessionId: run.sessionId,
        inputSource: 'system',
        clientRequestId: riRand(),
        endInterview: true,
      }, () => {}).catch((e2) => {
        if (e2 && e2.status === 400) return;
        throw e2;
      }).then(() => {
        if (!riAlive(run)) return;
        run.completed = true;
        run.summaryRequested = false;
        riEnsureSummary(run);
      }).catch((e3) => {
        if (!riAlive(run)) return;
        run.busy = false; run.summaryRequested = false; riSync();
        const errText2 = riErrorText(e3);
        riPill('报告失败', 'err'); riSetStatusSafe(run, '报告生成失败：' + errText2 + '（可点击重试生成报告）', 'err');
        mountReportErrorIntoDialog(run, errText2, () => { run.summaryForceEnded = false; riEnsureSummary(run); });
      });
      return;
    }
    run.busy = false; run.summaryRequested = false; riSync();
    const errText = riErrorText(err);
    riPill('报告失败', 'err'); riSetStatusSafe(run, '报告生成失败：' + errText + '（可点击重试生成报告）', 'err');
    mountReportErrorIntoDialog(run, errText, () => { run.summaryForceEnded = false; riEnsureSummary(run); });
  });
}

function maybeInitRoomAudio(run) {
  if (!riAlive(run) || run.audioInited || !run.audio || !run.sessionId) return;
  run.audioInited = true;
  if (run.camEnabled) {
    const vid = $('#riCamVideo'), wrap = $('#riCamWrap');
    run.audio.startCamera(vid).then((ok) => {
      if (!riAlive(run)) return;
      run.camOn = Boolean(ok);
      if (wrap) wrap.hidden = !ok;
      riSync();
    }).catch(() => {
      if (!riAlive(run)) return;
      run.camOn = false;
      run.camEnabled = false;
      if (wrap) wrap.hidden = true;
      toast('摄像头未能打开，已自动切换为纯语音模式继续面试');
      riSync();
    });
  }
  if (typeof run.audio.warmTts === 'function') run.audio.warmTts(run.sessionId);
  if (run.textOnly) {
    run.audioReady = false;
    updateLiveSubtitle('', '');
    riSync();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { run.audioReady = false; riSync(); return; }
  run.audio.initAsr({
    sid: run.sessionId,
    lang: run.language || 'zh',
    deviceId: run.micDeviceId || getPreferredMicDeviceId() || '',
  }).then((mode) => {
    if (!riAlive(run)) return;
    run.audioReady = true; run.voiceMode = mode;
    if (run.ready && !run.speaking && !run.listening && !run.paused && !run.awaitingNextRound && !run.busy) {
      run.listening = true;
      run.audio.startListening();
    }
    updateLiveSubtitle('', '');
    riSync();
  }).catch(() => { if (!riAlive(run)) return; run.audioReady = false; updateLiveSubtitle('', ''); riSync(); });
}

function findStrongClauseEnd(pending) {
  const cjkOrBang = pending.match(/^[\s\S]*?[。！？!?；;\n]/);
  const enDot = pending.match(/^[\s\S]*?[a-zA-Z0-9"')\]%]\.(?=\s+[A-Z"'(]|\s*$)/);
  let pick = cjkOrBang ? cjkOrBang[0] : null;
  if (enDot) {
    const cand = enDot[0];
    const tailWord = (cand.trim().split(/\s+/).pop() || '').toLowerCase();
    const isAbbr = /^(mr|mrs|ms|dr|prof|sr|jr|vs|etc|e\.g|i\.e|u\.s|u\.k|st|no|fig|inc|ltd|corp)\.$/.test(tailWord);
    if (!isAbbr && (!pick || cand.length < pick.length)) pick = cand;
  }
  return pick;
}

// Extract completed spoken clauses while interviewer.delta is streaming so
// Doubao Seed TTS 3.0 starts playing the opening clause before the full reply finishes.
function flushStreamedTtsClauses(run, forceAll) {
  if (!run.audio || !run.ttsStreaming || typeof run.audio.enqueueTtsSegment !== 'function') return;
  const text = run.qText || '';
  if (forceAll) {
    const tail = text.slice(run.ttsCursor || 0).trim();
    run.ttsCursor = text.length;
    if (tail) {
      run.ttsChunkCount = (run.ttsChunkCount || 0) + 1;
      run.audio.enqueueTtsSegment(tail);
    }
    return;
  }
  while (true) {
    const cursor = run.ttsCursor || 0;
    const pending = text.slice(cursor);
    if (!pending) break;
    const strongSeg = findStrongClauseEnd(pending);
    if (strongSeg && strongSeg.trim().length >= 5) {
      const seg = strongSeg.trim();
      run.ttsCursor = cursor + strongSeg.length;
      run.ttsChunkCount = (run.ttsChunkCount || 0) + 1;
      run.audio.enqueueTtsSegment(seg);
      continue;
    }
    // Fast first-audio hook: emit the first natural clause on comma/dash once >= 14 chars
    // so the candidate hears the interviewer's voice ~500ms after first tokens arrive.
    const minSoft = (run.ttsChunkCount || 0) === 0 ? 14 : 36;
    if (pending.length >= minSoft) {
      const soft = pending.match(/^[\s\S]*?(?:[，,]|——|\.\.\.|……)/);
      if (soft && soft[0].trim().length >= minSoft) {
        const seg = soft[0].trim();
        run.ttsCursor = cursor + soft[0].length;
        run.ttsChunkCount = (run.ttsChunkCount || 0) + 1;
        run.audio.enqueueTtsSegment(seg);
        continue;
      }
    }
    break;
  }
}

function scheduleNaturalSummary(run) {
  if (!riAlive(run) || run.summaryRequested || run.naturalSummaryPending) return;
  run.naturalSummaryPending = true;
  const waitAudio = (run.audio && !run.interruptedTurn && !run.paused && typeof run.audio.waitForActiveTts === 'function')
    ? run.audio.waitForActiveTts(4200)
    : Promise.resolve();
  waitAudio.finally(() => {
    run.naturalSummaryPending = false;
    if (riAlive(run) && !run.summaryRequested) riEnsureSummary(run);
  });
}

function rollbackFailedTurnMeta(run, meta) {
  if (!meta) return;
  if (typeof meta.prevMessagesLen === 'number' && Array.isArray(run.messages) && run.messages.length > meta.prevMessagesLen) {
    run.messages.length = meta.prevMessagesLen;
  }
  if (meta.bubbleEl && meta.bubbleEl.parentNode) {
    try { meta.bubbleEl.parentNode.removeChild(meta.bubbleEl); } catch (e) {}
  }
  if (meta.answerDraft) {
    const box = $('#riText');
    if (box && !box.value.trim()) box.value = meta.answerDraft;
  }
}

function riOnEvent(run, ev) {
  if (!riAlive(run) || !ev || typeof ev !== 'object') return;
  const type = ev.type || '';
  if (typeof ev.revision === 'number' && ev.revision >= 0) run.revision = ev.revision;

  if (type === 'session.ready' || (!run.sessionId && ev.sessionId)) {
    if (ev.sessionId) run.sessionId = Number(ev.sessionId);
    if (ev.language === 'en' || ev.language === 'zh') run.language = ev.language;
    const sess = $('#riSession'); if (sess) sess.textContent = run.sessionId ? '会话 #' + run.sessionId : '会话未建立';
    riPill('进行中', 'on'); riSetStatusSafe(run, '会话已建立，面试官准备开场…'); maybeInitRoomAudio(run); return;
  }
  if (type === 'turn.started') {
    run.qText = ''; run.ttsCursor = 0; run.ttsChunkCount = 0; run.ttsStreaming = false;
    run.turnMessageRecorded = false;
    run.interruptedTurn = false;
    run.awaitingNextRound = false;
    if (ev.language === 'en' || ev.language === 'zh') run.language = ev.language;
    if (ev.round) run.currentRound = Number(ev.round);
    run.interviewer = ev.interviewer || {};
    run.interviewerName = run.interviewer.name ? String(run.interviewer.name) : '面试官';
    run.roundNames = run.roundNames || {};
    if (ev.round && run.interviewerName) run.roundNames[Number(ev.round)] = run.interviewerName;
    run.answeredInRound = false; run.error = null;
    run.streamP = riMsg('ai', '', run.interviewerName);
    if (run.audio && run.sessionId && !run.paused && typeof run.audio.beginTtsTurn === 'function') {
      run.audio.beginTtsTurn({
        sid: run.sessionId,
        lang: run.language || 'zh',
        speaker: run.interviewer && (run.interviewer.voice || run.interviewer.voiceSpeaker),
        speechRate: run.interviewer && run.interviewer.speechRate,
        loudnessRate: run.interviewer && run.interviewer.loudnessRate,
        pitch: run.interviewer && run.interviewer.pitch,
        voiceStyle: run.interviewer && run.interviewer.voiceStyle,
      });
      run.ttsStreaming = true;
    }
    riQuestion('面试官正在提问…'); riPill('提问中', ''); riSetStatusSafe(run, run.interviewerName + ' 正在提问…'); riSync(); return;
  }
  if (type === 'interviewer.delta') {
    const content = typeof ev.content === 'string' ? ev.content : '';
    if (!content) return;
    if (!run.streamP) run.streamP = riMsg('ai', '', run.interviewerName || '面试官');
    run.qText = (run.qText || '') + content; run.streamP.textContent = run.qText;
    riQuestion(run.qText); riScroll();
    if (!run.paused && !run.interruptedTurn) flushStreamedTtsClauses(run, false);
    return;
  }
  if (type === 'turn.completed') {
    run.activeTurnMeta = null;
    if (!run.qText && typeof ev.content === 'string' && ev.content.trim()) {
      run.qText = ev.content.trim();
      if (!run.streamP) run.streamP = riMsg('ai', run.qText, run.interviewerName || '面试官');
      else run.streamP.textContent = run.qText;
    }
    if (run.qText && !run.turnMessageRecorded) {
      riQuestion(run.qText);
      run.messages.push({ role: 'interviewer', interviewerName: run.interviewerName, content: run.qText, round: run.currentRound });
      run.turnMessageRecorded = true;
    }
    let ttsPromise = null;
    if (run.audio && !run.paused && !run.interruptedTurn && !run.summaryRequested && !run.ended && run.qText) {
      if (run.ttsStreaming && typeof run.audio.endTtsTurn === 'function') {
        flushStreamedTtsClauses(run, true);
        run.ttsStreaming = false;
        ttsPromise = run.audio.endTtsTurn();
      } else if (!run.completed) {
        ttsPromise = run.audio.speakTts({
          sid: run.sessionId, text: run.qText, lang: run.language || 'zh',
          speaker: run.interviewer && (run.interviewer.voice || run.interviewer.voiceSpeaker),
          speechRate: run.interviewer && run.interviewer.speechRate,
          loudnessRate: run.interviewer && run.interviewer.loudnessRate,
          pitch: run.interviewer && run.interviewer.pitch,
          voiceStyle: run.interviewer && run.interviewer.voiceStyle,
        });
      }
    } else if (run.audio && run.ttsStreaming) {
      run.ttsStreaming = false;
      if (run.summaryRequested || run.ended || run.interruptedTurn || run.paused) run.audio.cancelTts();
    }

    if (run.completed || run.ended || run.summaryRequested) {
      run.busy = false;
      run.ready = false;
      riSync();
      return;
    }
    if (run.awaitingNextRound) {
      run.busy = false;
      run.ready = false;
      riSync();
      return;
    }

    run.busy = false; run.ready = true;
    riPill(run.paused ? '已暂停' : '等你回答', 'wait');
    if (!run.paused) {
      riSetStatusSafe(run, run.textOnly
        ? '轮到你作答 · 请在下方输入框输入回答并按 Enter 发送'
        : (run.audioReady ? '请直接开口作答，说完点击「提交语音回答」或打字提交' : '轮到你作答'));
    }
    riHint(run.textOnly ? 'Enter 发送文字，Shift+Enter 换行' : (run.audioReady ? '支持随时打断 · Enter 发送文字' : 'Enter 发送，Shift+Enter 换行'));
    riSync();
    if (run.textOnly && !run.paused) {
      const tb = $('#riText');
      if (tb && !tb.disabled) { try { tb.focus(); } catch (e) {} }
      return;
    }
    if (run.audio) {
      if (run.paused || run.interruptedTurn) {
        if (!run.paused && run.audioReady && !run.listening) {
          run.noSignalWarn = false;
          run.listening = true;
          run.audio.startListening();
          updateLiveSubtitle('', '');
          riSync();
        }
        return;
      }
      if (ttsPromise) {
        ttsPromise.then(() => {
          if (!riAlive(run) || run.paused || !run.ready || !run.audioReady || run.textOnly || run.awaitingNextRound || run.completed || run.ended || run.listening || run.busy) return;
          run.noSignalWarn = false; run.listening = true; run.audio.startListening(); updateLiveSubtitle('', ''); riSync();
        });
      } else if (run.audioReady && !run.paused && !run.listening) {
        run.noSignalWarn = false; run.listening = true; run.audio.startListening(); updateLiveSubtitle('', ''); riSync();
      }
    }
    return;
  }
  if (type === 'round.ended') {
    const round = Number(ev.round) || run.currentRound || 1;
    run.currentRound = round; run.ready = false; run.busy = false; run.listening = false;
    if (run.audio) run.audio.stopListening(false);
    if (round >= (run.totalRounds || 1)) {
      run.completed = true;
      clearResumableIfMatches(run.sessionId);
      riSync();
      riPill('已结束', 'done');
      riSetStatusSafe(run, '面试官正在收尾，马上生成评估报告…');
      scheduleNaturalSummary(run);
    } else {
      run.awaitingNextRound = true;
      riSync();
      riPill('本轮结束', 'wait');
      riSetStatusSafe(run, '第 ' + round + ' 轮已结束，点击「进入下一轮」继续 Gauntlet 面试');
    }
    return;
  }
  if (type === 'session.completed') {
    run.completed = true; run.ready = false; run.busy = false; run.awaitingNextRound = false; run.listening = false;
    clearResumableIfMatches(run.sessionId);
    if (run.audio) run.audio.stopListening(false);
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
    riSync();
    riPill('已结束', 'done');
    if (ev.endedReason === 'manual' || run.ended) {
      riSetStatusSafe(run, '面试已结束，正在整理最终评估…');
      riEnsureSummary(run);
    } else {
      riSetStatusSafe(run, '面试官正在收尾，马上生成评估报告…');
      scheduleNaturalSummary(run);
    }
    return;
  }
  if (type === 'error') {
    const failedMeta = run.activeTurnMeta;
    run.activeTurnMeta = null;
    rollbackFailedTurnMeta(run, failedMeta);
    run.busy = false; run.error = true; run.listening = false; run.ttsStreaming = false;
    if (run.kind === 'answer' || run.kind === 'skip') {
      run.ready = Boolean(run.sessionId && !run.completed && !run.ended && !run.awaitingNextRound);
    } else if (run.kind === 'next_round') {
      run.awaitingNextRound = true;
    } else {
      run.ready = false;
    }
    if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
    riSync();
    const message = (typeof ev.error === 'string' && ev.error ? ev.error : '面试服务返回错误') + (ev.code ? '（' + ev.code + '）' : '');
    riPill('出错', 'err'); riSetStatusSafe(run, message, 'err'); riMsg('sys', message);
  }
}

function riStartChat(run, kind, payload, turnMeta = null) {
  if (!riAlive(run)) return;
  run.busy = true; run.ready = false; run.kind = kind; run.activeTurnMeta = turnMeta; riSync();
  if (payload && payload.sessionId && run.pausedTotalMs > 0) {
    payload.pausedMs = Math.min(1800000, Math.max(0, Math.round(run.pausedTotalMs)));
  }
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  riPill(kind === 'open' ? '开场' : kind === 'next_round' ? '切轮中' : kind === 'end' ? '收尾' : '思考中', '');
  riStatus(kind === 'open' ? '正在准备开场问题…' : kind === 'next_round' ? '正在切换下一轮面试官…' : kind === 'end' ? '正在收尾面试…' : '面试官正在分析你的回答并规划追问…');
  window.LXR.interviewChat(payload, (ev) => riOnEvent(run, ev), ctrl ? { signal: ctrl.signal } : undefined)
    .then(() => {
      if (!riAlive(run)) return;
      run.activeTurnMeta = null;
      run.busy = false;
      riSync();
      if (kind === 'end' && !run.summaryRequested) riEnsureSummary(run);
    })
    .catch((err) => {
      if (!riAlive(run) || (err && err.name === 'AbortError')) return;
      run.busy = false;
      if (err && typeof err.revision === 'number' && err.revision >= 0) {
        run.revision = err.revision;
      }
      if (kind === 'end' && run.sessionId) {
        if (err && err.status === 400) {
          run.completed = true;
          riSync();
          riEnsureSummary(run);
          return;
        }
        if (err && err.status === 409 && (run.endRetryCount || 0) < 3) {
          run.endRetryCount = (run.endRetryCount || 0) + 1;
          const waitMs = err.code === 'REQUEST_IN_FLIGHT' ? 400 * run.endRetryCount : 60;
          window.setTimeout(() => {
            if (!riAlive(run) || run.summaryRequested) return;
            const retryPayload = Object.assign({}, payload, { clientRequestId: riRand() });
            if (run.endRetryCount >= 2) delete retryPayload.revision;
            else retryPayload.revision = run.revision;
            riStartChat(run, 'end', retryPayload);
          }, waitMs);
          return;
        }
      }
      const failedMeta = run.activeTurnMeta;
      run.activeTurnMeta = null;
      rollbackFailedTurnMeta(run, failedMeta);
      if (kind === 'answer' || kind === 'skip') {
        run.ready = Boolean(run.sessionId && !run.completed && !run.ended && !run.awaitingNextRound);
      } else if (kind === 'next_round') {
        run.awaitingNextRound = true;
      } else if (kind === 'end') {
        run.ended = false;
        run.endRetryCount = 0;
        run.ready = Boolean(run.sessionId && !run.completed);
      } else {
        run.ready = false;
      }
      riSync();
      const msg = riErrorText(err);
      if (kind === 'open' && err && (err.status === 402 || err.status === 403 || err.status === 409 || err.status === 429 || err.status >= 500)) {
        closeRealInterview();
        toast(msg);
        return;
      }
      riPill('出错', 'err'); riStatus(msg, 'err'); riMsg('sys', msg);
    });
}

function launchRoom(cfg) {
  if (ri) closeRealInterview();
  stopPreflightMedia();
  const j = cfg.job || {};
  const run = {
    id: (riSeq += 1), j, k: cfg.k || '', resumeId: Number(cfg.resumeId), jobId: Number(j.id) || 0,
    optimizationId: Number(cfg.optimizationId) > 0 ? Number(cfg.optimizationId) : null,
    resumeSourceKind: (Number(cfg.optimizationId) > 0 || cfg.resumeSourceKind === 'ats_optimized') ? 'ats_optimized' : 'original',
    resumeVersionTag: cfg.resumeVersionTag ? String(cfg.resumeVersionTag) : (Number(cfg.optimizationId) > 0 ? 'ATS 优化版' : '原始简历'),
    mode: cfg.mode === 'gauntlet' ? 'gauntlet' : 'single',
    totalRounds: cfg.mode === 'gauntlet' ? Math.max(2, Number(cfg.totalRounds) || 2) : 1,
    currentRound: 1, language: cfg.language === 'en' ? 'en' : 'zh',
    interviewType: cfg.interviewType || 'mixed',
    textOnly: Boolean(cfg.textOnly),
    camEnabled: Boolean(cfg.camEnabled) && !cfg.textOnly,
    micDeviceId: cfg.micDeviceId ? String(cfg.micDeviceId) : (getPreferredMicDeviceId() || ''),
    micDeviceLabel: '', muted: false, noSignalWarn: false, interruptedTurn: false,
    focusAreas: Array.isArray(cfg.focusAreas) ? cfg.focusAreas.slice(0, 4) : [],
    resumeName: cfg.resumeName ? String(cfg.resumeName) : '',
    sessionId: null, revision: 0, ready: false, busy: false, speaking: false,
    audioReady: false, audioInited: false, voiceMode: 'realtime',
    awaitingNextRound: false, ended: false, completed: false, summaryRequested: false,
    closed: false, reportDone: false, qText: '', streamP: null, aborts: [], messages: [],
    // 面试间（二级界面）状态：暂停、收音、摄像头、计时、本轮是否已作答、按轮记录面试官
    paused: false, listening: false, committing: false, camOn: false, error: null, roundNames: {},
    answeredInRound: false, elapsedBase: 0, timerResumedAt: 0, pausedStartedAt: 0, pausedTotalMs: 0,
    micLevel: 0, showSubtitle: true,
    askHeldAt: 0, askStartedOnDown: false, askSkipClick: false, lastSyncedAsr: '',
    turnMessageRecorded: false, activeTurnMeta: null, endRetryCount: 0, summaryRetryCount: 0, summaryForceEnded: false,
    launchCfg: Object.assign({}, cfg, { job: Object.assign({}, j) }),
  };
  run.audio = createAudioController({
    onSubtitle: updateLiveSubtitle,
    onModeChange: (m, reason) => { if (!riAlive(run)) return; run.voiceMode = m; riSync(); if (reason && m === 'asr_fallback') toast(reason); },
    onSpeakingChange: (sp) => { if (riAlive(run)) { run.speaking = sp; refreshLiveSubtitle(run); riSync(); } },
    onLevel: (lv) => {
      run.micLevel = Number(lv) || 0;
      if (lv >= 12 && run.noSignalWarn) { run.noSignalWarn = false; refreshLiveSubtitle(run); }
      const bar = $('#riMicBar');
      if (bar) bar.style.width = Math.max(4, lv) + '%';
    },
    onNoSignal: () => {
      if (!riAlive(run) || !run.listening || run.muted || run.paused) return;
      run.noSignalWarn = true;
      refreshLiveSubtitle(run);
    },
    onMicChanged: (info) => {
      if (!riAlive(run) || !info) return;
      if (info.deviceId) run.micDeviceId = info.deviceId;
      if (info.label) run.micDeviceLabel = info.label;
      const swBtn = $('#riMicSwitchBtn');
      if (swBtn && info.label) swBtn.title = '当前麦克风：' + info.label + '（点击切换）';
    },
  });
  // Unlock Web Audio playback/capture synchronously inside the user's click gesture.
  if (typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  ri = run;

  $('#riTitle').textContent = j.title || '模拟面试';
  $('#riSub').textContent = (j.c || j.company || '') + (j.city ? ' · ' + j.city : '');
  const subBox = $('#riSubtitleBox'), subTgl = $('#riSubToggle');
  if (subBox) subBox.hidden = false;
  if (subTgl) { subTgl.classList.add('on'); subTgl.textContent = '字幕已开'; subTgl.setAttribute('aria-pressed', 'true'); }
  const muteBtn = $('#riMuteBtn');
  if (muteBtn) {
    muteBtn.classList.remove('on');
    const muteLbl = muteBtn.querySelector('span');
    if (muteLbl) muteLbl.textContent = '静音';
  }
  const micBar = $('#riMicBar');
  if (micBar) micBar.style.width = '4%';
  const riInfoBtn = $('#riJobInfoBtn');
  if (riInfoBtn) {
    if (run.jobId > 0) { riInfoBtn.hidden = false; riInfoBtn.setAttribute('data-job-info', String(run.jobId)); }
    else { riInfoBtn.hidden = true; riInfoBtn.removeAttribute('data-job-info'); }
  }
  $('#riChat').innerHTML = ''; $('#riText').value = '';
  $('#riRep').hidden = true; $('#riRep').innerHTML = '';
  $('#riDlg').classList.remove('reported');
  $('#riMask').classList.remove('is-report');
  $('#riSession').textContent = '会话未建立';
  const wrap = $('#riCamWrap'); if (wrap) wrap.hidden = true;
  const micMenu = $('#riMicMenu'); if (micMenu) { micMenu.hidden = true; micMenu.innerHTML = ''; }
  const drawer = $('#rirChatDrawer');
  if (drawer) drawer.hidden = true;
  const chatBtn = $('[data-ri-chat]');
  if (chatBtn) chatBtn.setAttribute('aria-expanded', 'false');
  updateLiveSubtitle('', ''); riQuestion('正在联系面试官…'); riPill('连接中', '');
  riStatus('正在建立全真面试会话…');
  paintRoomStatic(run);
  startRoomClock(run);
  startWaveCanvas(run);
  riSync();
  $('#riMask').classList.add('on');
  document.body.style.overflow = 'hidden';

  const resVersionDesc = run.optimizationId
    ? ('ATS 优化版简历（' + resumeLabelOf(run) + '）')
    : ('原始简历（' + resumeLabelOf(run) + '）');
  riMsg('sys', '已按「' + (j.title || '目标岗位') + '」使用' + resVersionDesc + '发起 ' + (run.mode === 'gauntlet' ? run.totalRounds + ' 轮 Gauntlet' : '单轮专项') + ' 模拟面试。');
  const openPayload = {
    sessionId: null, inputSource: 'system', jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds,
    interviewType: run.interviewType, targetCompany: j.c || j.company || '',
    practiceMode: 'fresh', evaluationMode: 'dual',
  };
  if (run.optimizationId) openPayload.optimizationId = run.optimizationId;
  riStartChat(run, 'open', openPayload);
}

export function renderMockRunner(j, head, k) {
  const box = $('#mockRunner'); if (!box) return;
  const resumeId = confirmedResumeId() || realResumeId();
  const runKey = k || key(j);
  box.innerHTML = head + '<div class="meter"><div class="mrow"><span>全真 AI Mock</span><b class="num" style="font-size:16px">实时语音 + 雷达报告</b></div></div>'
    + (resumeId
      ? '<div class="ractions"><button class="btn-dark" data-ristart="' + esc(runKey) + '">进入全真面试间</button><button class="btn-ghost" data-back="mock">返回备场台</button></div>'
      : '<div class="rsec"><h4>请先确认一份简历后再开始</h4><div class="ractions"><button class="btn-lime" data-go="resume">去简历页</button><button class="btn-ghost" data-back="mock">返回列表</button></div></div>');
}

export function startConfiguredMock(cfg) { launchRoom(cfg); }

export function openRealInterview(k) {
  const j = findJob(k), resumeId = confirmedResumeId() || realResumeId();
  if (!j || !resumeId) { toast('需要已选岗位和已确认的简历'); return; }
  const qIt = qItemOf('mock', k) || qItemOf('ats', k);
  const resolvedId = Number(resolveJobId(k, j, qIt) || j.id || (/^\d+$/.test(String(k || '').trim()) ? Number(k) : 0)) || 0;
  if (!resolvedId) { toast('该岗位缺少在招编号，请返回列表后从「从公司库选岗」重新选择'); return; }
  const jobObj = Number(j.id) > 0 ? j : Object.assign({}, j, { id: String(resolvedId) });
  launchRoom({ resumeId, job: jobObj, k, mode: 'single', totalRounds: 1, language: 'zh', interviewType: 'mixed', camEnabled: false });
}

export function openHistoryInterview(id) {
  if (!window.LXR || typeof window.LXR.dashboardInterviewDetail !== 'function') return;
  if (ri) closeRealInterview();
  const run = {
    id: (riSeq += 1), sessionId: Number(id), isHistory: true,
    closed: false, aborts: [], messages: [], reportDone: false,
  };
  ri = run;
  $('#riTitle').textContent = '历史面试报告';
  $('#riSub').textContent = '记录 #' + id; $('#riSession').textContent = '会话 #' + id;
  const riInfoBtn0 = $('#riJobInfoBtn');
  if (riInfoBtn0) { riInfoBtn0.hidden = true; riInfoBtn0.removeAttribute('data-job-info'); }
  $('#riMask').classList.add('on', 'is-report'); $('#riDlg').classList.add('reported');
  mountReportLoadingIntoDialog(run, '正在加载历史面试评估报告…');
  document.body.style.overflow = 'hidden';
  window.LXR.dashboardInterviewDetail(id).then((res) => {
    if (!riAlive(run)) return;
    const iv = res && res.interview ? res.interview : {};
    const company = iv.target_company || '';
    const resolvedTitle = iv.job_title || (iv.interview_type ? (TYPE_LABEL[iv.interview_type] || iv.interview_type) : '');
    $('#riTitle').textContent = (company || '模拟面试') + ' · 历史评估';
    run.company = company;
    run.jobTitle = resolvedTitle;
    run.jobId = Number(iv.job_id) || 0;
    run.mode = iv.mode === 'gauntlet' ? 'gauntlet' : 'single';
    run.totalRounds = Number(iv.total_rounds) || 1;
    run.language = iv.language === 'en' ? 'en' : 'zh';
    run.interviewType = iv.interview_type || 'mixed';
    run.j = {
      id: run.jobId ? String(run.jobId) : '',
      title: resolvedTitle,
      company,
      c: company,
    };
    if (iv.feedback && typeof iv.feedback.realism_score === 'number') {
      run.feedbackState = {
        score: iv.feedback.realism_score,
        text: iv.feedback.feedback_text || '',
        submitted: true,
        status: iv.feedback.status || 'recorded',
      };
    }
    const riInfoBtn1 = $('#riJobInfoBtn');
    if (riInfoBtn1 && run.jobId > 0) {
      riInfoBtn1.hidden = false;
      riInfoBtn1.setAttribute('data-job-info', String(run.jobId));
    }
    run.messages = Array.isArray(iv.messages) ? iv.messages : [];
    if (typeof iv.overall_score === 'number') run.overallScore = iv.overall_score;
    const hasReport = iv.report && typeof iv.report === 'object' && Object.keys(iv.report).length > 0;
    if (hasReport) {
      showReportUI(run, iv.report, true);
      return;
    }
    const hasAnswers = iv.has_valid_answers === true || run.messages.some(
      (m) => m && (m.role === 'candidate' || m.role === 'user') && String(m.content || '').trim() && !SKIP_MARKERS.has(String(m.content || '').trim()),
    );
    if (hasAnswers) {
      riEnsureSummary(run);
    } else {
      run.busy = false;
      mountSkippedSummaryIntoDialog(run);
    }
  }).catch((err) => {
    if (!riAlive(run)) return;
    mountReportErrorIntoDialog(run, riErrorText(err), () => openHistoryInterview(id));
  });
}

export function closeRealInterview() {
  if (!ri) return;
  const run = ri; ri = null; run.closed = true;
  const canSaveResume = Boolean(
    run.sessionId
    && !run.isHistory
    && !run.completed
    && !run.ended
    && !run.summaryRequested
    && !run.reportDone,
  );
  if (canSaveResume) {
    resumableSession = {
      sessionId: run.sessionId,
      revision: run.revision,
      j: Object.assign({}, run.j || {}),
      k: run.k || '',
      resumeId: run.resumeId,
      optimizationId: run.optimizationId || null,
      resumeSourceKind: run.resumeSourceKind || 'original',
      resumeVersionTag: run.resumeVersionTag || '',
      jobId: run.jobId,
      mode: run.mode,
      totalRounds: run.totalRounds,
      currentRound: run.currentRound || 1,
      language: run.language || 'zh',
      interviewType: run.interviewType || 'mixed',
      textOnly: Boolean(run.textOnly),
      camEnabled: Boolean(run.camEnabled),
      micDeviceId: run.micDeviceId || '',
      focusAreas: Array.isArray(run.focusAreas) ? run.focusAreas.slice() : [],
      resumeName: run.resumeName || '',
      interviewer: run.interviewer || {},
      interviewerName: run.interviewerName || '面试官',
      roundNames: Object.assign({}, run.roundNames || {}),
      awaitingNextRound: Boolean(run.awaitingNextRound),
      answeredInRound: Boolean(run.answeredInRound),
      qText: run.qText || '',
      messages: Array.isArray(run.messages) ? run.messages.slice() : [],
      elapsedBase: roomElapsed(run),
      pausedTotalMs: (run.pausedTotalMs || 0) + (run.pausedStartedAt ? Math.max(0, Date.now() - run.pausedStartedAt) : 0),
      pausedAtExit: Date.now(),
      launchCfg: run.launchCfg ? Object.assign({}, run.launchCfg) : null,
    };
  }
  stopRoomClock();
  stopWaveCanvas();
  if (run.audio) try { run.audio.dispose(); } catch (e) {}
  (run.aborts || []).forEach((c) => { try { c.abort(); } catch (e) {} });
  const mask = $('#riMask'); if (mask) mask.classList.remove('on', 'is-report');
  const dlg = $('#riDlg'); if (dlg) dlg.classList.remove('reported');
  const rep = $('#riRep'); if (rep) { rep.hidden = true; rep.innerHTML = ''; }
  const drawer = $('#rirChatDrawer'); if (drawer) drawer.hidden = true;
  const micMenu = $('#riMicMenu'); if (micMenu) { micMenu.hidden = true; micMenu.innerHTML = ''; }
  document.body.style.overflow = '';
  if (canSaveResume) {
    try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
  }
}

export function resumeSavedInterview() {
  if (!resumableSession) return;
  const snap = resumableSession;
  resumableSession = null;
  try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
  if (ri) closeRealInterview();
  stopPreflightMedia();
  const j = snap.j || {};
  const extraPause = snap.pausedAtExit ? Math.max(0, Date.now() - snap.pausedAtExit) : 0;
  const run = {
    id: (riSeq += 1), j, k: snap.k || '', resumeId: Number(snap.resumeId), jobId: Number(snap.jobId) || 0,
    optimizationId: Number(snap.optimizationId) > 0 ? Number(snap.optimizationId) : null,
    resumeSourceKind: snap.resumeSourceKind || (Number(snap.optimizationId) > 0 ? 'ats_optimized' : 'original'),
    resumeVersionTag: snap.resumeVersionTag || '',
    mode: snap.mode === 'gauntlet' ? 'gauntlet' : 'single',
    totalRounds: snap.totalRounds || 1,
    currentRound: snap.currentRound || 1,
    language: snap.language === 'en' ? 'en' : 'zh',
    interviewType: snap.interviewType || 'mixed',
    textOnly: Boolean(snap.textOnly),
    camEnabled: Boolean(snap.camEnabled) && !snap.textOnly,
    micDeviceId: snap.micDeviceId || (getPreferredMicDeviceId() || ''),
    micDeviceLabel: '', muted: false, noSignalWarn: false, interruptedTurn: false,
    focusAreas: Array.isArray(snap.focusAreas) ? snap.focusAreas.slice(0, 4) : [],
    resumeName: snap.resumeName || '',
    sessionId: Number(snap.sessionId), revision: Number(snap.revision) || 0,
    ready: !snap.awaitingNextRound, busy: false, speaking: false,
    audioReady: false, audioInited: false, voiceMode: 'realtime',
    awaitingNextRound: Boolean(snap.awaitingNextRound), ended: false, completed: false, summaryRequested: false,
    closed: false, reportDone: false, qText: snap.qText || '', streamP: null, aborts: [],
    messages: Array.isArray(snap.messages) ? snap.messages.slice() : [],
    interviewer: snap.interviewer || {}, interviewerName: snap.interviewerName || '面试官',
    paused: false, listening: false, committing: false, camOn: false, error: null,
    roundNames: Object.assign({}, snap.roundNames || {}),
    answeredInRound: Boolean(snap.answeredInRound),
    elapsedBase: Number(snap.elapsedBase) || 0, timerResumedAt: Date.now(),
    pausedStartedAt: 0, pausedTotalMs: (Number(snap.pausedTotalMs) || 0) + extraPause,
    micLevel: 0, showSubtitle: true, askHeldAt: 0, askStartedOnDown: false, askSkipClick: false,
    lastSyncedAsr: '', turnMessageRecorded: true, activeTurnMeta: null,
    endRetryCount: 0, summaryRetryCount: 0, summaryForceEnded: false,
    launchCfg: snap.launchCfg,
  };
  run.audio = createAudioController({
    onSubtitle: updateLiveSubtitle,
    onModeChange: (m, reason) => { if (!riAlive(run)) return; run.voiceMode = m; riSync(); if (reason && m === 'asr_fallback') toast(reason); },
    onSpeakingChange: (sp) => { if (riAlive(run)) { run.speaking = sp; refreshLiveSubtitle(run); riSync(); } },
    onLevel: (lv) => {
      run.micLevel = Number(lv) || 0;
      if (lv >= 12 && run.noSignalWarn) { run.noSignalWarn = false; refreshLiveSubtitle(run); }
      const bar = $('#riMicBar');
      if (bar) bar.style.width = Math.max(4, lv) + '%';
    },
    onNoSignal: () => {
      if (!riAlive(run) || !run.listening || run.muted || run.paused) return;
      run.noSignalWarn = true;
      refreshLiveSubtitle(run);
    },
    onMicChanged: (info) => {
      if (!riAlive(run) || !info) return;
      if (info.deviceId) run.micDeviceId = info.deviceId;
      if (info.label) run.micDeviceLabel = info.label;
      const swBtn = $('#riMicSwitchBtn');
      if (swBtn && info.label) swBtn.title = '当前麦克风：' + info.label + '（点击切换）';
    },
  });
  if (typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  ri = run;

  $('#riTitle').textContent = j.title || '模拟面试';
  $('#riSub').textContent = (j.c || j.company || '') + (j.city ? ' · ' + j.city : '');
  $('#riChat').innerHTML = ''; $('#riText').value = '';
  $('#riRep').hidden = true; $('#riRep').innerHTML = '';
  $('#riDlg').classList.remove('reported');
  $('#riMask').classList.remove('is-report');
  $('#riSession').textContent = '会话 #' + run.sessionId;
  run.messages.forEach((m) => {
    if (!m) return;
    const role = (m.role === 'candidate' || m.role === 'user') ? 'me' : 'ai';
    riMsg(role, m.content || '', m.interviewerName || (role === 'me' ? '你' : run.interviewerName));
  });
  paintRoomStatic(run);
  stopRoomClock();
  paintRoomClock(run);
  roomTimer = window.setInterval(() => { if (ri && !ri.closed && !ri.paused) paintRoomClock(ri); }, 1000);
  startWaveCanvas(run);
  riQuestion(run.qText || '请继续回答当前问题');
  riPill(run.awaitingNextRound ? '本轮结束' : '等你回答', 'wait');
  riStatus(run.awaitingNextRound ? '点击「进入下一轮」继续面试' : '已恢复之前的模拟面试，请继续作答');
  updateLiveSubtitle('', '');
  riSync();
  $('#riMask').classList.add('on');
  document.body.style.overflow = 'hidden';
  maybeInitRoomAudio(run);
}

export function finishSavedInterview() {
  if (!resumableSession) return;
  resumeSavedInterview();
  endRealInterview();
}

export async function sendRealAnswer(overrideText, overrideSource) {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.busy || !run.sessionId || !run.ready || run.ended || run.completed || run.summaryRequested) return;
  if (run.paused) { toast('面试已暂停，继续后再作答'); return; }
  const box = $('#riText');
  let answer = String(overrideText !== undefined ? overrideText : (box ? box.value : '')).trim();
  if (!answer) { toast('请先开口或输入一点回答内容'); return; }
  if (answer.length > 4000) answer = answer.slice(0, 4000);
  run.ttsStreaming = false;
  if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
  const prevMessagesLen = run.messages.length;
  const bubbleP = riMsg('me', answer);
  const bubbleEl = bubbleP && bubbleP.parentElement ? bubbleP.parentElement : null;
  run.messages.push({ role: 'candidate', content: answer, round: run.currentRound });
  if (box) box.value = '';
  run.lastSyncedAsr = '';
  run.ready = false; run.busy = true; run.listening = false; run.answeredInRound = true;
  updateLiveSubtitle('', '');
  riSync();

  let plan = null, planToken = null;
  if (window.LXR && typeof window.LXR.interviewTurnPlan === 'function') {
    try {
      // Bound pre-plan wait to 220 ms so slow networks never stall the interview;
      // if it exceeds the budget, /api/interview/chat computes the exact same plan in-memory (<1 ms).
      const tp = await Promise.race([
        window.LXR.interviewTurnPlan(run.sessionId, run.revision, answer),
        new Promise((resolve) => window.setTimeout(() => resolve(null), 220)),
      ]);
      if (tp && tp.plan && tp.token) { plan = tp.plan; planToken = tp.token; }
    } catch (e) {}
  }
  const payload = {
    sessionId: run.sessionId, revision: run.revision, inputSource: overrideSource || 'typed',
    answer, clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds,
  };
  if (plan && planToken) { payload.turnPlan = plan; payload.turnPlanToken = planToken; }
  riStartChat(run, 'answer', payload, { prevMessagesLen, bubbleEl, answerDraft: answer });
}

export async function commitVoiceAnswer() {
  if (!ri || !riAlive(ri) || !ri.audio || ri.committing) return;
  const run = ri;
  run.committing = true;
  run.listening = false;
  riSync();
  try {
    const res = await run.audio.finishListeningAndCollect();
    if (!riAlive(run)) return;
    const tb = $('#riText');
    const typedVal = tb ? String(tb.value || '').trim() : '';
    const asrText = String((res && res.text) || '').trim();
    const lastSynced = String(run.lastSyncedAsr || '').trim();
    const userEditedBox = Boolean(typedVal && typedVal !== lastSynced);
    let txt = '';
    if (!userEditedBox) {
      txt = asrText || typedVal;
    } else if (lastSynced && asrText.startsWith(lastSynced) && asrText.length > lastSynced.length) {
      const deltaSpeech = asrText.slice(lastSynced.length).trim();
      txt = deltaSpeech ? joinBilingualText(typedVal, deltaSpeech) : typedVal;
    } else if (!lastSynced && asrText && typedVal.indexOf(asrText) < 0) {
      txt = joinBilingualText(typedVal, asrText);
    } else {
      txt = typedVal;
    }
    if (!txt) {
      toast('没有识别到有效语音，可再说一遍或改用文字提交');
      if (riAlive(run) && !run.paused && run.ready && run.audioReady && !run.busy) {
        run.listening = true; run.audio.startListening(); updateLiveSubtitle('', '');
      }
      riSync();
      return;
    }
    await sendRealAnswer(txt, userEditedBox ? 'typed' : ((res && res.source) || 'asr'));
  } catch (err) {
    if (riAlive(run)) { riSync(); toast(riErrorText(err)); }
  } finally {
    if (riAlive(run)) { run.committing = false; riSync(); }
  }
}

export function interruptInterviewer() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  ri.interruptedTurn = true;
  ri.ttsStreaming = false;
  ri.audio.cancelTts(); ri.speaking = false;
  if (ri.muted) toggleMockMute();
  if (ri.ready && ri.audioReady && !ri.textOnly && !ri.paused && !ri.listening) {
    ri.noSignalWarn = false;
    ri.listening = true;
    ri.audio.startListening();
  }
  updateLiveSubtitle('', '');
  riSync();
  if (ri.ready) {
    toast(ri.textOnly ? '已停止语音播报，请在下方输入框作答' : '已打断面试官，现在可以作答');
  } else {
    riSetStatusSafe(ri, '已停止语音播报，题目生成完成后立即进入作答…');
    toast('已停止面试官播报，题目生成完即可作答');
  }
}

export function toggleMockMute() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  if (typeof ri.audio.unlockAudio === 'function') ri.audio.unlockAudio();
  const muted = ri.audio.toggleMute(), btn = $('#riMuteBtn');
  ri.muted = Boolean(muted);
  if (!muted) ri.noSignalWarn = false;
  const label = btn && btn.querySelector('span');
  if (label) label.textContent = muted ? '恢复麦克风' : '静音';
  if (btn) btn.classList.toggle('on', muted);
  refreshLiveSubtitle(ri);
  riSync();
}

export function closeRoomMicMenu() {
  const menu = $('#riMicMenu');
  if (menu && !menu.hidden) menu.hidden = true;
}

export async function toggleRoomMicMenu() {
  const run = ri;
  const menu = $('#riMicMenu');
  if (!run || !riAlive(run) || !menu) return;
  if (!menu.hidden) { menu.hidden = true; return; }
  const devices = await listAudioInputDevices();
  if (!riAlive(run)) return;
  if (!devices.length) {
    toast('当前浏览器未返回可切换的麦克风列表');
    return;
  }
  const curId = String(run.micDeviceId || '');
  menu.innerHTML = '<div class="rir-micmenu-hd">选择收音麦克风</div>'
    + devices.map((d) => {
      const on = d.deviceId === curId;
      return '<button type="button" class="rir-micmenu-it' + (on ? ' on' : '') + '" data-ri-mic-pick="' + esc(d.deviceId) + '">'
        + '<span>' + esc(d.label) + '</span>' + (on ? '<i>当前</i>' : '') + '</button>';
    }).join('');
  menu.hidden = false;
}

export async function pickRoomMicDevice(deviceId) {
  const run = ri;
  closeRoomMicMenu();
  if (!run || !riAlive(run) || !run.audio || typeof run.audio.switchMicrophone !== 'function') return;
  try {
    const ok = await run.audio.switchMicrophone(deviceId);
    if (!riAlive(run) || !ok) return;
    run.noSignalWarn = false;
    if (run.muted) toggleMockMute();
    refreshLiveSubtitle(run);
    riSync();
    const active = typeof run.audio.getActiveMic === 'function' ? run.audio.getActiveMic() : null;
    toast('已切换麦克风' + (active && active.label ? '：' + active.label : ''));
  } catch {
    toast('切换麦克风失败，请检查设备连接与浏览器授权');
  }
}

export function nextGauntletRound() {
  if (!ri || !riAlive(ri) || !ri.awaitingNextRound) return;
  const run = ri; run.awaitingNextRound = false;
  if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
  run.listening = false;
  riStartChat(run, 'next_round', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'system',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, switchNext: true,
  });
}

export function endRealInterview() {
  if (!ri || !riAlive(ri)) return;
  const run = ri;
  if (run.summaryRequested) return;
  clearResumableIfMatches(run.sessionId);
  if (run.busy || run.committing) {
    const activeAborts = run.aborts ? run.aborts.splice(0) : [];
    activeAborts.forEach((c) => { try { c.abort(); } catch (e) {} });
    const pendingMeta = run.activeTurnMeta;
    run.activeTurnMeta = null;
    rollbackFailedTurnMeta(run, pendingMeta);
    run.busy = false;
    run.committing = false;
  }
  if (run.paused && run.pausedStartedAt) {
    run.pausedTotalMs = (run.pausedTotalMs || 0) + Math.max(0, Date.now() - run.pausedStartedAt);
    run.pausedStartedAt = 0;
  }
  run.ttsStreaming = false;
  run.listening = false;
  run.paused = false;
  run.speaking = false;
  if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
  if (run.ended || run.completed) { if (run.sessionId) riEnsureSummary(run); else closeRealInterview(); return; }
  run.ended = true; run.ready = false; run.endRetryCount = 0; riSync(); riMsg('sys', '你主动结束了本次模拟面试。');
  if (!run.sessionId) { closeRealInterview(); return; }
  riStartChat(run, 'end', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'system',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, endInterview: true,
  });
}

/* ---------------------------------------------------------------- 面试间二级交互 */

// 摄像头：只在本地预览，画面永不上传（与备场指示灯一致）。开启失败要有交代，不静默降级。
export async function toggleInterviewCam() {
  const run = ri;
  if (!run || !riAlive(run) || !run.audio) return;
  const wrap = $('#riCamWrap'), vid = $('#riCamVideo');
  if (run.camOn) {
    try { run.audio.stopCamera(); } catch (e) {}
    run.camOn = false;
    if (vid) vid.srcObject = null;
    if (wrap) wrap.hidden = true;
    riSync();
    return;
  }
  try {
    const ok = await run.audio.startCamera(vid);
    if (!riAlive(run)) return;
    run.camOn = Boolean(ok);
    if (wrap) wrap.hidden = !ok;
    if (!ok) toast('摄像头不可用，可仅用语音完成整场面试');
  } catch (err) {
    if (!riAlive(run)) return;
    run.camOn = false;
    if (wrap) wrap.hidden = true;
    toast('摄像头未授权或不可用（可继续用语音完成面试）');
  }
  riSync();
}

// 暂停：停掉 TTS 与收音、冻结计时；不向服务端发任何状态变更，恢复后回到同一题继续作答。
export function toggleInterviewPause() {
  const run = ri;
  if (!run || !riAlive(run) || !run.sessionId || run.ended || run.completed || run.summaryRequested) return;
  if (run.paused) {
    run.paused = false;
    if (run.pausedStartedAt) {
      run.pausedTotalMs = (run.pausedTotalMs || 0) + Math.max(0, Date.now() - run.pausedStartedAt);
      run.pausedStartedAt = 0;
    }
    run.timerResumedAt = Date.now();
    if (run.ready && run.audioReady && !run.textOnly && run.audio && !run.awaitingNextRound && !run.busy) {
      run.noSignalWarn = false;
      run.listening = true;
      run.audio.startListening({ preserve: true });
    }
    riPill(run.awaitingNextRound ? '本轮结束' : (run.ready ? '等你回答' : '进行中'), (run.ready || run.awaitingNextRound) ? 'wait' : 'on');
    riStatus(run.ready ? '面试已继续，之前的语音内容已保留，请继续作答' : '面试已继续');
    refreshLiveSubtitle(run);
    toast('面试已继续');
  } else {
    run.paused = true;
    run.pausedStartedAt = Date.now();
    run.listening = false;
    run.ttsStreaming = false;
    if (run.audio) {
      run.audio.cancelTts();
      if (typeof run.audio.stopListening === 'function') run.audio.stopListening(true);
    }
    run.speaking = false;
    if (run.timerResumedAt) { run.elapsedBase = roomElapsed(run); run.timerResumedAt = 0; }
    riPill('已暂停', 'wait');
    updateLiveSubtitle('', '');
    riStatus('面试已暂停 · 点「继续面试」回到刚才那一题');
  }
  riSync();
}

// 跳过此问：走接口的 skipQuestion:true 显式换题推进，不触发服务端整轮超时 409。
export function skipCurrentQuestion() {
  const run = ri;
  if (!run || !riAlive(run)) return;
  if (!run.sessionId) { toast('会话还没建立，稍等再试'); return; }
  if (run.busy) { toast('等面试官这一轮说完再跳过'); return; }
  if (!run.ready) { toast('面试官还没问完，无法跳过'); return; }
  if (run.paused) { toast('面试已暂停，继续后再跳过'); return; }
  if (run.ended || run.completed || run.summaryRequested) return;
  run.ttsStreaming = false;
  if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
  run.listening = false;
  const box = $('#riText');
  const prevDraft = box ? box.value : '';
  if (box) box.value = '';
  run.lastSyncedAsr = '';
  const skipMarker = run.language === 'en' ? '(Skipped this question)' : '（跳过本题）';
  const prevMessagesLen = run.messages.length;
  run.messages.push({ role: 'candidate', content: skipMarker, round: run.currentRound });
  updateLiveSubtitle('', '');
  const sysP = riMsg('sys', '（已跳过此问，等待下一个问题）');
  const bubbleEl = sysP && sysP.parentElement ? sysP.parentElement : null;
  riStartChat(run, 'skip', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'typed',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, skipQuestion: true,
  }, { prevMessagesLen, bubbleEl, answerDraft: prevDraft });
}

export function toggleSubtitle() {
  const run = ri;
  const box = $('#riSubtitleBox'), btn = $('#riSubToggle');
  if (!box) return;
  const next = box.hidden;
  box.hidden = !next;
  if (run) run.showSubtitle = next;
  if (btn) {
    btn.classList.toggle('on', next);
    btn.textContent = next ? '字幕已开' : '字幕已关';
    btn.setAttribute('aria-pressed', next ? 'true' : 'false');
  }
}

export function toggleInterviewChat() {
  const run = ri;
  if (!run) return;
  const drawer = $('#rirChatDrawer');
  const btn = $('[data-ri-chat]');
  if (!drawer) return;
  const open = drawer.hidden;
  drawer.hidden = !open;
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) riScroll();
}

// 「我要回答」：
// - 若当前未收音：按下即开始收音；松手 ≥450ms 自动提交（按住说话）；短按 <450ms 保持持续收音，等再次点击提交。
// - 若当前已在收音：点击直接提交语音回答（避免 pointerdown 刚开录、100ms 后 click 立刻提交空语音）。
export function pressAskButton() {
  const run = ri;
  if (!run || !riAlive(run)) return;
  if (run.audio && typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  if (run.speaking && !run.listening) {
    run.askHeldAt = 0;
    run.askStartedOnDown = false;
    run.askSkipClick = true;
    interruptInterviewer();
    return;
  }
  run.askHeldAt = Date.now();
  run.askStartedOnDown = false;
  if (run.paused || run.textOnly || !run.audioReady || !run.ready || run.busy || run.committing) return;
  if (run.muted) {
    toggleMockMute();
    toast('已自动解除静音，请开始发言');
  }
  if (run.listening) return;
  run.interruptedTurn = true;
  run.ttsStreaming = false;
  if (run.audio) run.audio.cancelTts();
  run.speaking = false;
  run.noSignalWarn = false;
  run.listening = true;
  run.askStartedOnDown = true;
  if (run.audio) run.audio.startListening();
  updateLiveSubtitle('', '');
  riSync();
}

export function releaseAskButton() {
  const run = ri;
  if (!run || !riAlive(run) || !run.askHeldAt) return;
  const held = Date.now() - run.askHeldAt;
  const startedOnDown = Boolean(run.askStartedOnDown);
  run.askHeldAt = 0;
  run.askStartedOnDown = false;
  if (!startedOnDown) return;
  // 无论长按还是短按，这次 pointerdown 刚启动了收音，必须跳过紧随其后的 click，
  // 防止短按 100ms 后 clickAskButton() 把刚开启的收音立刻当成「提交」。
  run.askSkipClick = true;
  if (held >= 450 && run.listening) {
    commitVoiceAnswer();
  }
}

export function clickAskButton() {
  const run = ri;
  if (!run || !riAlive(run)) return;
  if (run.audio && typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  if (run.askSkipClick) { run.askSkipClick = false; return; }
  if (run.committing) return;
  if (run.paused) { toast('面试已暂停，继续后再回答'); return; }
  if (run.speaking && !run.listening) { interruptInterviewer(); return; }
  if (run.textOnly) {
    const tb = $('#riText');
    if (tb && !tb.disabled) { try { tb.focus(); } catch (e) {} }
    toast('当前为免麦纯文字练习模式，请在下方输入框作答');
    return;
  }
  if (!run.audioReady) { toast('语音通道还没就绪：可以先用下方文字作答'); return; }
  if (!run.ready) { toast('等面试官问完这一题再开始回答'); return; }
  if (run.muted) {
    toggleMockMute();
    toast('已解除静音，请直接开口作答');
    if (run.listening) return;
  }
  if (run.listening) { commitVoiceAnswer(); return; }
  run.interruptedTurn = true;
  run.ttsStreaming = false;
  if (run.audio) run.audio.cancelTts();
  run.speaking = false;
  run.noSignalWarn = false;
  run.listening = true;
  run.audio.startListening();
  updateLiveSubtitle('', '');
  riSync();
}
