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
import { t, isEn, fmtNum, onLocaleChange } from './i18n-mod.js';

let ri = null;
let riSeq = 0;
let roomTimer = 0;
let waveRaf = 0;
let resumableSession = null;

const SKIP_MARKER_ZH = '\uff08\u8df3\u8fc7\u672c\u9898\uff09';
const SKIP_MARKERS = new Set([SKIP_MARKER_ZH, '(Skipped this question)']);
const defaultInterviewLang = () => (isEn() ? 'en' : 'zh');
const normalizeInterviewLang = (v) => (v === 'en' ? 'en' : (v === 'zh' ? 'zh' : defaultInterviewLang()));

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
  const snap = resumableSession;
  resumableSession = null;
  try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
  if (snap.sessionId && window.LXR && typeof window.LXR.interviewChat === 'function') {
    window.LXR.interviewChat({
      sessionId: snap.sessionId,
      inputSource: 'system',
      clientRequestId: riRand(),
      jobId: snap.jobId,
      resumeId: snap.resumeId,
      language: snap.language || defaultInterviewLang(),
      mode: snap.mode || 'single',
      totalRounds: snap.totalRounds || 1,
      endInterview: true,
    }, () => {}).then(() => {
      if (window.LXR && typeof window.LXR.refreshCredits === 'function') {
        window.LXR.refreshCredits().catch(() => {});
      }
    }).catch(() => {});
  }
}

function stopWaveCanvas() {
  if (waveRaf) {
    cancelAnimationFrame(waveRaf);
    waveRaf = 0;
  }
}

// Liorvix 主题 56 柱水平声波图（实时响应日间/夜间主题色）：真实 TTS 频谱驱动，静音或未播放时回退自然波形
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
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const bars = 56;
    const gap = 3;
    const bw = (W - gap * (bars - 1)) / bars;
    const nowSec = Date.now() / 1000;
    const grad = ctx2d.createLinearGradient(0, 0, W, 0);
    if (isDark) {
      grad.addColorStop(0, '#E4F222');
      grad.addColorStop(0.55, '#B9CC12');
      grad.addColorStop(1, '#59C98D');
    } else {
      grad.addColorStop(0, '#001D21');
      grad.addColorStop(0.55, '#155652');
      grad.addColorStop(1, '#9EB50C');
    }
    ctx2d.fillStyle = grad;
    const r = Math.min(bw / 2, 3);
    for (let i = 0; i < bars; i += 1) {
      let amp;
      if (hasFreq) {
        const idx = Math.min(dataArr.length - 1, Math.floor(Math.pow(i / bars, 1.5) * dataArr.length));
        amp = Math.max(dataArr[idx] / 255, 0.05);
      } else if (run.speaking) {
        amp = 0.25 + 0.55 * Math.abs(Math.sin(nowSec * 3.2 + i * 0.32)) * (0.5 + 0.5 * Math.sin(nowSec * 1.3 + i * 0.11));
      } else if (run.listening && !run.muted) {
        const lv = Math.min(1, Math.max(0.06, (run.micLevel || 0) / 100));
        amp = 0.06 + lv * 0.45 * Math.abs(Math.sin(nowSec * 2.4 + i * 0.28));
      } else {
        amp = 0.05 + 0.015 * Math.sin(nowSec * 1.5 + i * 0.4);
      }
      const h = Math.max(4, amp * H * 0.92);
      const x = i * (bw + gap);
      const y = (H - h) / 2;
      if (typeof ctx2d.roundRect === 'function') {
        ctx2d.beginPath();
        ctx2d.roundRect(x, y, bw, h, r);
        ctx2d.fill();
      } else {
        ctx2d.fillRect(x, y, bw, h);
      }
    }
  };
  render();
}

export function getRealInterview() { return ri; }
function riAlive(run) { return !!ri && !!run && ri.id === run.id && !run.closed; }
function riRand() { return 'web-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function riPill(text, tone) { const el = $('#riPill'); if (el) { el.textContent = text; el.className = 'ripill' + (tone ? ' ' + tone : ''); } }
function riStatus(text, tone) { const el = $('#riStatus'); if (el) { el.textContent = text; el.className = 'ristatus' + (tone ? ' ' + tone : ''); } }
function riHint(text) { const el = $('#riHint'); if (el) el.textContent = text; }
function riQuestion(text) { const el = $('#riQ'); if (el) el.textContent = text || t('mock.room.connectingInterviewer'); }
function riScroll() { const b = $('#riChat'); if (b) b.scrollTop = b.scrollHeight; }
function riSetStatusSafe(run, text, tone) { if (riAlive(run)) riStatus(text, tone); }

/* ---------------------------------------------------------------- Interview Room dynamic copy */

function typeLabelOf(type) {
  if (type === 'technical') return t('mock.type.technical');
  if (type === 'behavioral') return t('mock.type.behavioral');
  if (type === 'hr') return t('mock.type.hr');
  if (type === 'case') return t('mock.type.case');
  return t('mock.type.mixed');
}

function dimPresetOf(type) {
  if (type === 'technical') {
    return [[t('mock.dim.depth'), 'Depth'], [t('mock.dim.architecture'), 'Architecture'], [t('mock.dim.optimization'), 'Optimization']];
  }
  if (type === 'behavioral') {
    return [[t('mock.dim.star'), 'STAR'], [t('mock.dim.impact'), 'Impact'], [t('mock.dim.reflection'), 'Reflection']];
  }
  if (type === 'hr') {
    return [[t('mock.dim.motivation'), 'Motivation'], [t('mock.dim.stability'), 'Stability'], [t('mock.dim.communication'), 'Communication']];
  }
  if (type === 'case') {
    return [[t('mock.dim.mece'), 'MECE'], [t('mock.dim.hypothesis'), 'Hypothesis'], [t('mock.dim.sizing'), 'Sizing']];
  }
  return [[t('mock.dim.structure'), 'Structure'], [t('mock.dim.evidence'), 'Evidence'], [t('mock.dim.fit'), 'Fit']];
}

function regionLabelOf(code) {
  const c = String(code || '').toLowerCase();
  if (c === 'us') return t('mock.region.us');
  if (c === 'uk') return t('mock.region.uk');
  if (c === 'sg') return t('mock.region.sg');
  if (c === 'cn') return t('mock.region.cn');
  if (c === 'ca') return t('mock.region.ca');
  if (c === 'au') return t('mock.region.au');
  if (c === 'hk') return t('mock.region.hk');
  return String(code || '');
}

function resumeVersionTagOf(run) {
  if (run.resumeVersionKind === 'ats_other') return t('mock.resumeTag.atsOther');
  if (run.resumeVersionKind === 'ats_job' || run.optimizationId || run.resumeSourceKind === 'ats_optimized') {
    return t('mock.resumeTag.ats');
  }
  return t('mock.resumeTag.original');
}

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
  if (hit) return hit.name || hit.file_name || t('mock.resumeFallback', { id: run.resumeId });
  return run.resumeName || t('mock.resumeFallback', { id: run.resumeId });
}

function focusDimsOf(run) {
  const dna = Array.isArray(run.focusAreas) ? run.focusAreas.filter(Boolean) : [];
  if (dna.length) return dna.slice(0, 4).map((name) => ({ name: String(name), hint: '' }));
  return dimPresetOf(run.interviewType).map(([name, hint]) => ({ name, hint }));
}

function resumeTagsOf(run) {
  const items = (window.LXR && Array.isArray(window.LXR.resumeItems)) ? window.LXR.resumeItems : [];
  const hit = items.find((it) => it && String(it.realId) === String(run.resumeId));
  const tags = [];
  const match = (hit && hit.match) || {};
  (Array.isArray(match.roles) ? match.roles : []).slice(0, 2).forEach((r) => { if (r) tags.push(String(r)); });
  const regions = (Array.isArray(match.regions) ? match.regions : []).slice(0, 2)
    .map((code) => regionLabelOf(code))
    .filter(Boolean);
  if (regions.length) tags.push(regions.join(' / '));
  return tags;
}

function roomAgentText(run) {
  if (run.summaryRequested) return t('mock.room.agentGenerating');
  if (run.completed || run.ended) return t('mock.room.agentEnded');
  if (run.paused) return t('mock.room.agentPaused');
  if (!run.sessionId) return t('mock.room.agentConnecting');
  if (run.speaking) return t('mock.room.agentSpeaking');
  if (run.busy) return t('mock.room.agentAnalyzing');
  if (run.ready) return run.listening ? t('mock.room.agentListening') : t('mock.room.agentWaiting');
  return t('mock.room.agentPreparing');
}

function roomTipText(run) {
  if (run.summaryRequested) return t('mock.room.tipGenerating');
  if (run.completed || run.ended) return t('mock.room.tipEnded');
  if (run.paused) return t('mock.room.tipPaused');
  if (!run.sessionId) return t('mock.room.tipConnecting');
  if (run.speaking) return t('mock.room.tipSpeaking');
  if (run.busy) return t('mock.room.tipBusy');
  if (run.listening) return t('mock.room.tipListening');
  if (run.ready) return t('mock.room.tipReady');
  return t('mock.room.tipDefault');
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
    const label = total === 1
      ? (typeLabelOf(run.interviewType) || t('mock.mode.singleFull'))
      : (who ? t('mock.room.roundWithWho', { n: i, who }) : t('mock.roundN', { n: i }));
    const done = finished || i < round;
    const on = !done && i === round;
    let st = t('mock.room.roundPending');
    if (done) st = t('mock.room.roundDone');
    else if (on) st = run.speaking ? t('mock.room.roundSpeaking') : run.ready ? t('mock.room.roundReady') : run.paused ? t('mock.room.roundPaused') : t('mock.room.roundActive');
    rows.push('<li class="' + (done ? 'done' : on ? 'on' : '') + '"><span class="n">' + i + '.</span>'
      + '<b>' + esc(label) + '</b><span class="st">' + esc(st) + '</span></li>');
  }
  box.innerHTML = rows.join('');
}

function paintRoomStatic(run) {
  const roundLine = $('#rirStageLine');
  if (roundLine) roundLine.textContent = typeLabelOf(run.interviewType);
  const resumeEl = $('#rirResumeName');
  if (resumeEl) {
    const isAts = Boolean(run.optimizationId || run.resumeSourceKind === 'ats_optimized');
    const tag = resumeVersionTagOf(run);
    const fn = resumeLabelOf(run);
    resumeEl.innerHTML = '<span class="rir-res-fn" title="' + esc(fn) + '">' + esc(fn) + '</span>'
      + '<span class="rir-res-tag ' + (isAts ? 'is-ats' : 'is-orig') + '">' + esc(tag) + '</span>';
  }
  const cfgEl = $('#rirConfig');
  if (cfgEl) {
    cfgEl.textContent = [
      run.mode === 'gauntlet' ? t('mock.mode.gauntletRounds', { n: Math.max(2, Number(run.totalRounds) || 2) }) : t('mock.mode.singleShort'),
      run.language === 'en' ? t('mock.lang.en') : t('mock.lang.zh'),
      typeLabelOf(run.interviewType),
    ].join(' · ');
  }
  const dims = $('#rirDims');
  if (dims) {
    dims.innerHTML = focusDimsOf(run).map((d) => (
      '<li><b>' + esc(d.name) + '</b>'
      + (d.hint && d.hint.toLowerCase() !== d.name.toLowerCase() ? '<em>' + esc(t('mock.parenWrap', { text: d.hint })) + '</em>' : '')
      + '</li>'
    )).join('');
  }
  const tags = $('#rirTags');
  if (tags) {
    const list = resumeTagsOf(run);
    tags.innerHTML = list.length
      ? list.map((tag) => '<span>' + esc(tag) + '</span>').join('')
      : '<span class="rir-tagempty">' + esc(t('mock.room.noProfileTags')) + '</span>';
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
    noteEl.textContent = skipped > 0
      ? t('mock.room.progNoteSkipped', { round, total, answered: fmtNum(answered), skipped: fmtNum(skipped) })
      : t('mock.room.progNote', { round, total, answered: fmtNum(answered) });
  }
  paintRoomRounds(run);
  const iv = run.interviewer || {};
  const ivName = run.interviewerName || t('mock.role.aiInterviewer');
  const ivCompany = String(iv.company || (run.j && (run.j.c || run.j.company)) || '').trim();
  const ivTitle = iv.title
    ? (run.language === 'en' ? (iv.title.en || iv.title.zh || '') : (iv.title.zh || iv.title.en || ''))
    : '';
  const topName = $('#riInterviewerTop'); if (topName) topName.textContent = ivName;
  const midName = $('#riInterviewerName'); if (midName) midName.textContent = ivName;
  const subWho = $('#riSubWho'); if (subWho) subWho.textContent = ivName;
  const badge = $('#riInterviewerBadge');
  if (badge) badge.textContent = [ivTitle, ivName, ivCompany].filter(Boolean).join(' · ') || t('mock.role.interviewer');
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
  label.textContent = who || (role === 'ai' ? t('mock.role.interviewer') : role === 'me' ? t('mock.role.you') : t('mock.role.system'));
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
    if (endSpan) endSpan.textContent = (run.ended && !run.reportDone && !run.summaryRequested) ? t('mock.room.retryReport') : t('mock.room.endInterview');
  }
  if (commit) commit.disabled = (Boolean(run.textOnly) && !run.speaking) || (!canAnswer && !run.speaking);
  if (intr) intr.hidden = !run.speaking;
  if (mute) mute.disabled = !run.audioReady || Boolean(run.textOnly);
  const micSwitch = $('#riMicSwitchBtn');
  if (micSwitch) micSwitch.disabled = !run.audioReady || Boolean(run.textOnly);
  const camFoot = $('#riCamFoot');
  if (camFoot) camFoot.textContent = run.muted ? t('mock.room.youMuted') : t('mock.role.you');
  const recBadge = $('#riRecBadge');
  if (recBadge) recBadge.hidden = !(run.listening && !run.muted && !run.paused);
  const camWrap = $('#riCamWrap'), camPh = $('#riCamPlaceholder');
  if (camWrap) camWrap.hidden = !run.camOn;
  if (camPh) camPh.hidden = Boolean(run.camOn);
  const camToggle = $('#rirCamToggle'), camToggleLbl = $('#rirCamToggleLabel');
  if (camToggle) camToggle.classList.toggle('on', Boolean(run.camOn));
  if (camToggleLbl) camToggleLbl.textContent = run.camOn ? t('mock.room.camOff') : t('mock.room.camOn');
  if (nxt) nxt.hidden = !run.awaitingNextRound;
  const rndEl = $('#riRoundPill');
  if (rndEl) rndEl.textContent = t('mock.room.roundPill', { current: run.currentRound || 1, total: run.totalRounds || 1 });

  const modeEl = $('#riVoicePill');
  if (modeEl) {
    modeEl.textContent = !run.sessionId ? t('mock.room.connStarting')
      : run.paused ? t('mock.room.connPaused')
        : run.textOnly ? t('mock.room.connTextOnly')
          : run.audioReady ? (run.voiceMode === 'asr_fallback' ? t('mock.room.connStandardVoice') : t('mock.room.connDuplexVoice'))
            : t('mock.room.connTextFallback');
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
    if (label) label.textContent = run.paused ? t('mock.room.resume') : t('mock.room.pause');
  }

  const camBtn = $('#rirCamBtn');
  if (camBtn) {
    const label = $('#rirCamLabel');
    if (label) label.textContent = run.camOn ? t('mock.room.camOff') : t('mock.room.camOn');
    camBtn.classList.toggle('on', Boolean(run.camOn));
    camBtn.setAttribute('aria-pressed', run.camOn ? 'true' : 'false');
  }

  if (commit) {
    commit.classList.toggle('listening', Boolean(run.listening && !run.muted));
    commit.classList.toggle('speaking', Boolean(run.speaking && !run.listening));
    commit.classList.toggle('busy', Boolean(run.busy || run.committing));
    const askLabel = $('#rirAskLabel');
    if (askLabel) {
      askLabel.textContent = run.committing ? t('mock.room.askCommitting')
        : run.awaitingNextRound ? t('mock.room.askNextRound')
          : run.busy ? t('mock.room.askBusy')
            : run.speaking ? t('mock.room.askSpeaking')
              : run.textOnly ? t('mock.room.askTextOnly')
                : !run.audioReady ? t('mock.room.askVoiceNotReady')
                  : run.muted ? t('mock.room.askMuted')
                    : run.listening ? t('mock.room.askListening')
                      : t('mock.room.askIdle');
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
    box.textContent = t('mock.sub.paused');
  } else if (ri.muted) {
    box.textContent = t('mock.sub.muted');
  } else if (ri.speaking) {
    box.textContent = t('mock.sub.speaking');
  } else if (ri.listening && ri.noSignalWarn) {
    box.textContent = t('mock.sub.noSignal');
  } else if (ri.listening) {
    box.textContent = t('mock.sub.listening');
  } else if (ri.textOnly) {
    box.textContent = ri.speaking
      ? t('mock.sub.textOnlySpeaking')
      : t('mock.sub.textOnlyReady');
  } else if (ri.audioReady) {
    box.textContent = ri.ready ? t('mock.sub.audioReadyTurn') : t('mock.sub.audioReadyWait');
  } else {
    box.textContent = ri.audioInited ? t('mock.sub.audioIniting') : t('mock.sub.audioOff');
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
  run.reportSkipped = false; run.reportErrorMsg = ''; run.reportErrorRetry = null;
  clearResumableIfMatches(run.sessionId);
  if (run.k) markJobDone('mock', run.k, t('mock.queue.reportReady'), { sessionId: run.sessionId, jobId: run.jobId });
  if (run.audio) run.audio.cancelTts();
  riSync();
  mountReportIntoDialog(run, report, isHistory, () => {
    riPill(t('mock.pill.reported'), 'done');
    riSetStatusSafe(run, isHistory ? t('mock.status.historyReport') : t('mock.status.liveReport'));
    if (!isHistory) refreshMockHistory();
  });
}

function riEnsureSummary(run) {
  if (!riAlive(run) || run.summaryRequested) return;
  if (!run.sessionId) { riSetStatusSafe(run, t('mock.status.noSessionSummary')); return; }
  clearResumableIfMatches(run.sessionId);
  run.summaryRequested = true; run.busy = true; run.ready = false;
  run.reportSkipped = false; run.reportErrorMsg = ''; run.reportErrorRetry = null; run.loadingPhase = 'start';
  if (run.timerResumedAt) { run.elapsedBase = roomElapsed(run); run.timerResumedAt = 0; }
  stopRoomClock();
  stopWaveCanvas();
  if (run.audio) run.audio.cancelTts();
  riSync(); riPill(t('mock.pill.generating'), 'wait'); riSetStatusSafe(run, t('mock.status.generatingReport'));
  mountReportLoadingIntoDialog(run, t('mock.report.loadingPhaseStart'));
  let ctrl = null;
  try { ctrl = new AbortController(); run.aborts.push(ctrl); } catch (e) { ctrl = null; }
  window.LXR.interviewSummary(run.sessionId, run.language || defaultInterviewLang(), (ev) => {
    if (!riAlive(run) || !ev || typeof ev !== 'object') return;
    if (ev.done === true && ev.report) {
      if (typeof ev.score === 'number') run.overallScore = ev.score;
      if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
      showReportUI(run, ev.report, Boolean(run.isHistory));
      return;
    }
    if (ev.done === true && ev.skipped) {
      run.busy = false;
      run.reportSkipped = true;
      riSync();
      riPill(t('mock.pill.skipped'), 'wait');
      riSetStatusSafe(run, t('mock.status.summarySkipped'));
      if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
      mountSkippedSummaryIntoDialog(run);
      return;
    }
    if (typeof ev.error === 'string' && ev.error) {
      run.busy = false; run.summaryRequested = false;
      run.reportErrorMsg = ev.error; run.reportErrorRetry = () => riEnsureSummary(run);
      riSync();
      riPill(t('mock.pill.reportErr'), 'err'); riSetStatusSafe(run, t('mock.status.reportFailed', { err: ev.error }), 'err');
      mountReportErrorIntoDialog(run, ev.error, run.reportErrorRetry);
      return;
    }
    if (ev.phase === 'writing') {
      run.loadingPhase = 'writing';
      riSetStatusSafe(run, t('mock.status.writingReport'));
      const loadMsg = $('#riRepLoadingMsg');
      if (loadMsg) loadMsg.textContent = t('mock.report.loadingPhaseWriting');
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
        run.busy = false; run.summaryRequested = false;
        const errText2 = riErrorText(e3);
        run.reportErrorMsg = errText2;
        run.reportErrorRetry = () => { run.summaryForceEnded = false; riEnsureSummary(run); };
        riSync();
        riPill(t('mock.pill.reportErr'), 'err'); riSetStatusSafe(run, t('mock.status.reportFailed', { err: errText2 }), 'err');
        mountReportErrorIntoDialog(run, errText2, run.reportErrorRetry);
      });
      return;
    }
    run.busy = false; run.summaryRequested = false;
    const errText = riErrorText(err);
    run.reportErrorMsg = errText;
    run.reportErrorRetry = () => { run.summaryForceEnded = false; riEnsureSummary(run); };
    riSync();
    riPill(t('mock.pill.reportErr'), 'err'); riSetStatusSafe(run, t('mock.status.reportFailed', { err: errText }), 'err');
    mountReportErrorIntoDialog(run, errText, run.reportErrorRetry);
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
      toast(t('mock.toast.camFallback'));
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
    lang: run.language || defaultInterviewLang(),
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
    const sess = $('#riSession'); if (sess) sess.textContent = run.sessionId ? t('mock.sessionNum', { id: run.sessionId }) : t('mock.room.sessionNone');
    riPill(t('mock.pill.active'), 'on'); riSetStatusSafe(run, t('mock.status.sessionReady')); maybeInitRoomAudio(run); return;
  }
  if (type === 'turn.started') {
    run.qText = ''; run.ttsCursor = 0; run.ttsChunkCount = 0; run.ttsStreaming = false;
    run.turnMessageRecorded = false;
    run.interruptedTurn = false;
    run.awaitingNextRound = false;
    if (ev.language === 'en' || ev.language === 'zh') run.language = ev.language;
    if (ev.round) run.currentRound = Number(ev.round);
    run.interviewer = ev.interviewer || {};
    run.interviewerName = run.interviewer.name ? String(run.interviewer.name) : t('mock.role.interviewer');
    run.roundNames = run.roundNames || {};
    if (ev.round && run.interviewerName) run.roundNames[Number(ev.round)] = run.interviewerName;
    run.answeredInRound = false; run.error = null;
    run.streamP = riMsg('ai', '', run.interviewerName);
    if (run.audio && run.sessionId && !run.paused && typeof run.audio.beginTtsTurn === 'function') {
      run.audio.beginTtsTurn({
        sid: run.sessionId,
        lang: run.language || defaultInterviewLang(),
        speaker: run.interviewer && (run.interviewer.voice || run.interviewer.voiceSpeaker),
        speechRate: run.interviewer && run.interviewer.speechRate,
        loudnessRate: run.interviewer && run.interviewer.loudnessRate,
        pitch: run.interviewer && run.interviewer.pitch,
        voiceStyle: run.interviewer && run.interviewer.voiceStyle,
      });
      run.ttsStreaming = true;
    }
    riQuestion(t('mock.room.interviewerAsking')); riPill(t('mock.pill.asking'), ''); riSetStatusSafe(run, t('mock.status.whoAsking', { name: run.interviewerName })); riSync(); return;
  }
  if (type === 'interviewer.delta') {
    const content = typeof ev.content === 'string' ? ev.content : '';
    if (!content) return;
    if (!run.streamP) run.streamP = riMsg('ai', '', run.interviewerName || t('mock.role.interviewer'));
    run.qText = (run.qText || '') + content; run.streamP.textContent = run.qText;
    riQuestion(run.qText); riScroll();
    if (!run.paused && !run.interruptedTurn) flushStreamedTtsClauses(run, false);
    return;
  }
  if (type === 'turn.completed') {
    run.activeTurnMeta = null;
    if (!run.qText && typeof ev.content === 'string' && ev.content.trim()) {
      run.qText = ev.content.trim();
      if (!run.streamP) run.streamP = riMsg('ai', run.qText, run.interviewerName || t('mock.role.interviewer'));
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
          sid: run.sessionId, text: run.qText, lang: run.language || defaultInterviewLang(),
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
    riPill(run.paused ? t('mock.pill.paused') : t('mock.pill.yourTurn'), 'wait');
    if (!run.paused) {
      riSetStatusSafe(run, run.textOnly
        ? t('mock.status.yourTurnTextOnly')
        : (run.audioReady ? t('mock.status.yourTurnVoice') : t('mock.status.yourTurnBasic')));
    }
    riHint(run.textOnly ? t('mock.hint.textOnly') : (run.audioReady ? t('mock.hint.voiceReady') : t('mock.hint.basic')));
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
      riPill(t('mock.pill.ended'), 'done');
      riSetStatusSafe(run, t('mock.status.wrappingUp'));
      scheduleNaturalSummary(run);
    } else {
      run.awaitingNextRound = true;
      riSync();
      riPill(t('mock.pill.roundEnded'), 'wait');
      riSetStatusSafe(run, t('mock.status.roundEndedNext', { n: round }));
    }
    return;
  }
  if (type === 'session.completed') {
    run.completed = true; run.ready = false; run.busy = false; run.awaitingNextRound = false; run.listening = false;
    clearResumableIfMatches(run.sessionId);
    if (run.audio) run.audio.stopListening(false);
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
    riSync();
    riPill(t('mock.pill.ended'), 'done');
    if (ev.endedReason === 'manual' || run.ended) {
      riSetStatusSafe(run, t('mock.status.manualEnded'));
      riEnsureSummary(run);
    } else {
      riSetStatusSafe(run, t('mock.status.wrappingUp'));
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
    const message = (typeof ev.error === 'string' && ev.error ? ev.error : t('mock.err.serviceError')) + (ev.code ? t('mock.parenWrap', { text: ev.code }) : '');
    riPill(t('mock.pill.error'), 'err'); riSetStatusSafe(run, message, 'err'); riMsg('sys', message);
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
  riPill(kind === 'open' ? t('mock.pill.opening') : kind === 'next_round' ? t('mock.pill.switching') : kind === 'end' ? t('mock.pill.closing') : t('mock.pill.thinking'), '');
  riStatus(kind === 'open' ? t('mock.status.opening') : kind === 'next_round' ? t('mock.status.switchingRound') : kind === 'end' ? t('mock.status.closing') : t('mock.status.thinking'));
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
      riPill(t('mock.pill.error'), 'err'); riStatus(msg, 'err'); riMsg('sys', msg);
    });
}

function launchRoom(cfg) {
  if (ri) closeRealInterview();
  if (resumableSession) {
    resumableSession = null;
    try { window.dispatchEvent(new CustomEvent('lxr:mock-resumable')); } catch (e) {}
  }
  stopPreflightMedia();
  const j = cfg.job || {};
  const optId = Number(cfg.optimizationId) > 0 ? Number(cfg.optimizationId) : null;
  const run = {
    id: (riSeq += 1), j, k: cfg.k || '', resumeId: Number(cfg.resumeId), jobId: Number(j.id) || 0,
    optimizationId: optId,
    resumeSourceKind: (optId || cfg.resumeSourceKind === 'ats_optimized') ? 'ats_optimized' : 'original',
    resumeVersionKind: cfg.resumeVersionKind || (optId ? 'ats_job' : 'original'),
    mode: cfg.mode === 'gauntlet' ? 'gauntlet' : 'single',
    totalRounds: cfg.mode === 'gauntlet' ? Math.max(2, Number(cfg.totalRounds) || 2) : 1,
    currentRound: 1, language: normalizeInterviewLang(cfg.language),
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
    closed: false, reportDone: false, reportSkipped: false, reportErrorMsg: '', reportErrorRetry: null, loadingPhase: '',
    qText: '', streamP: null, aborts: [], messages: [],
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
      if (swBtn && info.label) swBtn.title = t('mock.room.currentMicTitle', { label: info.label });
    },
  });
  // Unlock Web Audio playback/capture synchronously inside the user's click gesture.
  if (typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  ri = run;

  $('#riTitle').textContent = j.title || t('mock.defaultTitle');
  $('#riSub').textContent = (j.c || j.company || '') + (j.city ? ' · ' + j.city : '');
  const subBox = $('#riSubtitleBox'), subTgl = $('#riSubToggle');
  if (subBox) subBox.hidden = false;
  if (subTgl) { subTgl.classList.add('on'); subTgl.textContent = t('mock.room.subOn'); subTgl.setAttribute('aria-pressed', 'true'); }
  const muteBtn = $('#riMuteBtn');
  if (muteBtn) {
    muteBtn.classList.remove('on');
    const muteLbl = muteBtn.querySelector('span');
    if (muteLbl) muteLbl.textContent = t('mock.room.mute');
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
  $('#riSession').textContent = t('mock.room.sessionNone');
  const wrap = $('#riCamWrap'); if (wrap) wrap.hidden = true;
  const micMenu = $('#riMicMenu'); if (micMenu) { micMenu.hidden = true; micMenu.innerHTML = ''; }
  const drawer = $('#rirChatDrawer');
  if (drawer) drawer.hidden = true;
  const chatBtn = $('[data-ri-chat]');
  if (chatBtn) chatBtn.setAttribute('aria-expanded', 'false');
  updateLiveSubtitle('', ''); riQuestion(t('mock.room.connectingInterviewer')); riPill(t('mock.pill.connecting'), '');
  riStatus(t('mock.status.creatingSession'));
  paintRoomStatic(run);
  startRoomClock(run);
  startWaveCanvas(run);
  riSync();
  $('#riMask').classList.add('on');
  document.body.style.overflow = 'hidden';

  const resVersionDesc = run.optimizationId
    ? t('mock.room.sysResumeAts', { name: resumeLabelOf(run) })
    : t('mock.room.sysResumeOrig', { name: resumeLabelOf(run) });
  const modeDesc = run.mode === 'gauntlet'
    ? t('mock.mode.gauntletRounds', { n: run.totalRounds })
    : t('mock.mode.singleShort');
  riMsg('sys', t('mock.room.sysStarted', {
    role: j.title || t('mock.targetJobFallback'),
    resume: resVersionDesc,
    mode: modeDesc,
  }));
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
  box.innerHTML = head + '<div class="meter"><div class="mrow"><span>' + esc(t('mock.runner.title')) + '</span><b class="num" style="font-size:16px">' + esc(t('mock.runner.subtitle')) + '</b></div></div>'
    + (resumeId
      ? '<div class="ractions"><button class="btn-dark" data-ristart="' + esc(runKey) + '">' + esc(t('mock.runner.enter')) + '</button><button class="btn-ghost" data-back="mock">' + esc(t('mock.report.backToSetup')) + '</button></div>'
      : '<div class="rsec"><h4>' + esc(t('mock.runner.needResume')) + '</h4><div class="ractions"><button class="btn-lime" data-go="resume">' + esc(t('mock.runner.goResume')) + '</button><button class="btn-ghost" data-back="mock">' + esc(t('mock.setup.backList')) + '</button></div></div>');
}

export function startConfiguredMock(cfg) { launchRoom(cfg); }

export function openRealInterview(k) {
  const j = findJob(k), resumeId = confirmedResumeId() || realResumeId();
  if (!j || !resumeId) { toast(t('mock.toast.needJobAndResume')); return; }
  const qIt = qItemOf('mock', k) || qItemOf('ats', k);
  const resolvedId = Number(resolveJobId(k, j, qIt) || j.id || (/^\d+$/.test(String(k || '').trim()) ? Number(k) : 0)) || 0;
  if (!resolvedId) { toast(t('mock.toast.missingJobId')); return; }
  const jobObj = Number(j.id) > 0 ? j : Object.assign({}, j, { id: String(resolvedId) });
  launchRoom({ resumeId, job: jobObj, k, mode: 'single', totalRounds: 1, language: defaultInterviewLang(), interviewType: 'mixed', camEnabled: false });
}

export function openHistoryInterview(id) {
  if (!window.LXR || typeof window.LXR.dashboardInterviewDetail !== 'function') return;
  if (ri) closeRealInterview();
  const run = {
    id: (riSeq += 1), sessionId: Number(id), isHistory: true,
    closed: false, aborts: [], messages: [], reportDone: false,
    reportSkipped: false, reportErrorMsg: '', reportErrorRetry: null, loadingPhase: 'history',
  };
  ri = run;
  $('#riTitle').textContent = t('mock.history.title');
  $('#riSub').textContent = t('mock.history.recordNum', { id });
  $('#riSession').textContent = t('mock.sessionNum', { id });
  const riInfoBtn0 = $('#riJobInfoBtn');
  if (riInfoBtn0) { riInfoBtn0.hidden = true; riInfoBtn0.removeAttribute('data-job-info'); }
  $('#riMask').classList.add('on', 'is-report'); $('#riDlg').classList.add('reported');
  mountReportLoadingIntoDialog(run, t('mock.history.loading'));
  document.body.style.overflow = 'hidden';
  window.LXR.dashboardInterviewDetail(id).then((res) => {
    if (!riAlive(run)) return;
    const iv = res && res.interview ? res.interview : {};
    const company = iv.target_company || '';
    const resolvedTitle = iv.job_title || (iv.interview_type ? typeLabelOf(iv.interview_type) : '');
    $('#riTitle').textContent = t('mock.history.companyTitle', { company: company || t('mock.defaultTitle') });
    run.company = company;
    run.jobTitle = resolvedTitle;
    run.jobId = Number(iv.job_id) || 0;
    run.mode = iv.mode === 'gauntlet' ? 'gauntlet' : 'single';
    run.totalRounds = Number(iv.total_rounds) || 1;
    run.language = normalizeInterviewLang(iv.language);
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
      run.reportSkipped = true;
      mountSkippedSummaryIntoDialog(run);
    }
  }).catch((err) => {
    if (!riAlive(run)) return;
    const msg = riErrorText(err);
    run.reportErrorMsg = msg;
    run.reportErrorRetry = () => openHistoryInterview(id);
    mountReportErrorIntoDialog(run, msg, run.reportErrorRetry);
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
      resumeVersionKind: run.resumeVersionKind || (run.optimizationId ? 'ats_job' : 'original'),
      jobId: run.jobId,
      mode: run.mode,
      totalRounds: run.totalRounds,
      currentRound: run.currentRound || 1,
      language: run.language || defaultInterviewLang(),
      interviewType: run.interviewType || 'mixed',
      textOnly: Boolean(run.textOnly),
      camEnabled: Boolean(run.camEnabled),
      micDeviceId: run.micDeviceId || '',
      focusAreas: Array.isArray(run.focusAreas) ? run.focusAreas.slice() : [],
      resumeName: run.resumeName || '',
      interviewer: run.interviewer || {},
      interviewerName: run.interviewerName || '',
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
  const optId = Number(snap.optimizationId) > 0 ? Number(snap.optimizationId) : null;
  const run = {
    id: (riSeq += 1), j, k: snap.k || '', resumeId: Number(snap.resumeId), jobId: Number(snap.jobId) || 0,
    optimizationId: optId,
    resumeSourceKind: snap.resumeSourceKind || (optId ? 'ats_optimized' : 'original'),
    resumeVersionKind: snap.resumeVersionKind || (optId ? 'ats_job' : 'original'),
    mode: snap.mode === 'gauntlet' ? 'gauntlet' : 'single',
    totalRounds: snap.totalRounds || 1,
    currentRound: snap.currentRound || 1,
    language: normalizeInterviewLang(snap.language),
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
    closed: false, reportDone: false, reportSkipped: false, reportErrorMsg: '', reportErrorRetry: null, loadingPhase: '',
    qText: snap.qText || '', streamP: null, aborts: [],
    messages: Array.isArray(snap.messages) ? snap.messages.slice() : [],
    interviewer: snap.interviewer || {}, interviewerName: snap.interviewerName || t('mock.role.interviewer'),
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
      if (swBtn && info.label) swBtn.title = t('mock.room.currentMicTitle', { label: info.label });
    },
  });
  if (typeof run.audio.unlockAudio === 'function') run.audio.unlockAudio();
  ri = run;

  $('#riTitle').textContent = j.title || t('mock.defaultTitle');
  $('#riSub').textContent = (j.c || j.company || '') + (j.city ? ' · ' + j.city : '');
  $('#riChat').innerHTML = ''; $('#riText').value = '';
  $('#riRep').hidden = true; $('#riRep').innerHTML = '';
  $('#riDlg').classList.remove('reported');
  $('#riMask').classList.remove('is-report');
  $('#riSession').textContent = t('mock.sessionNum', { id: run.sessionId });
  run.messages.forEach((m) => {
    if (!m) return;
    const role = (m.role === 'candidate' || m.role === 'user') ? 'me' : 'ai';
    riMsg(role, m.content || '', m.interviewerName || (role === 'me' ? t('mock.role.you') : run.interviewerName));
  });
  paintRoomStatic(run);
  stopRoomClock();
  paintRoomClock(run);
  roomTimer = window.setInterval(() => { if (ri && !ri.closed && !ri.paused) paintRoomClock(ri); }, 1000);
  startWaveCanvas(run);
  riQuestion(run.qText || t('mock.room.resumePrompt'));
  riPill(run.awaitingNextRound ? t('mock.pill.roundEnded') : t('mock.pill.yourTurn'), 'wait');
  riStatus(run.awaitingNextRound ? t('mock.status.resumedNextRound') : t('mock.status.resumedSession'));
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
  if (run.paused) { toast(t('mock.toast.pausedAnswer')); return; }
  const box = $('#riText');
  let answer = String(overrideText !== undefined ? overrideText : (box ? box.value : '')).trim();
  if (!answer) { toast(t('mock.toast.emptyAnswer')); return; }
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
      toast(t('mock.toast.noSpeech'));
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
    toast(ri.textOnly ? t('mock.toast.stoppedTtsTextOnly') : t('mock.toast.interruptedReady'));
  } else {
    riSetStatusSafe(ri, t('mock.status.interruptedGenerating'));
    toast(t('mock.toast.interruptedWait'));
  }
}

export function toggleMockMute() {
  if (!ri || !riAlive(ri) || !ri.audio) return;
  if (typeof ri.audio.unlockAudio === 'function') ri.audio.unlockAudio();
  const muted = ri.audio.toggleMute(), btn = $('#riMuteBtn');
  ri.muted = Boolean(muted);
  if (!muted) ri.noSignalWarn = false;
  const label = btn && btn.querySelector('span');
  if (label) label.textContent = muted ? t('mock.room.unmute') : t('mock.room.mute');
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
    toast(t('mock.toast.noMicList'));
    return;
  }
  const curId = String(run.micDeviceId || '');
  menu.innerHTML = '<div class="rir-micmenu-hd">' + esc(t('mock.room.micMenuHeader')) + '</div>'
    + devices.map((d) => {
      const on = d.deviceId === curId;
      return '<button type="button" class="rir-micmenu-it' + (on ? ' on' : '') + '" data-ri-mic-pick="' + esc(d.deviceId) + '">'
        + '<span>' + esc(d.label) + '</span>' + (on ? '<i>' + esc(t('mock.currentBadge')) + '</i>' : '') + '</button>';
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
    toast(active && active.label ? t('mock.toast.micSwitchedNamed', { label: active.label }) : t('mock.toast.micSwitched'));
  } catch {
    toast(t('mock.toast.micSwitchFail'));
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
  run.ended = true; run.ready = false; run.endRetryCount = 0; riSync(); riMsg('sys', t('mock.room.sysEndedByUser'));
  if (!run.sessionId) { closeRealInterview(); return; }
  riStartChat(run, 'end', {
    sessionId: run.sessionId, revision: run.revision, inputSource: 'system',
    clientRequestId: riRand(), jobId: run.jobId, resumeId: run.resumeId,
    language: run.language, mode: run.mode, totalRounds: run.totalRounds, endInterview: true,
  });
}

/* ---------------------------------------------------------------- Room Controls */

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
    if (!ok) toast(t('mock.toast.camUnavailable'));
  } catch (err) {
    if (!riAlive(run)) return;
    run.camOn = false;
    if (wrap) wrap.hidden = true;
    toast(t('mock.toast.camDenied'));
  }
  riSync();
}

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
    riPill(run.awaitingNextRound ? t('mock.pill.roundEnded') : (run.ready ? t('mock.pill.yourTurn') : t('mock.pill.active')), (run.ready || run.awaitingNextRound) ? 'wait' : 'on');
    riStatus(run.ready ? t('mock.status.resumedWithVoice') : t('mock.status.resumed'));
    refreshLiveSubtitle(run);
    toast(t('mock.toast.resumed'));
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
    riPill(t('mock.pill.paused'), 'wait');
    updateLiveSubtitle('', '');
    riStatus(t('mock.status.paused'));
  }
  riSync();
}

export function skipCurrentQuestion() {
  const run = ri;
  if (!run || !riAlive(run)) return;
  if (!run.sessionId) { toast(t('mock.toast.skipNoSession')); return; }
  if (run.busy) { toast(t('mock.toast.skipBusy')); return; }
  if (!run.ready) { toast(t('mock.toast.skipNotReady')); return; }
  if (run.paused) { toast(t('mock.toast.skipPaused')); return; }
  if (run.ended || run.completed || run.summaryRequested) return;
  run.ttsStreaming = false;
  if (run.audio) { run.audio.stopListening(false); run.audio.cancelTts(); }
  run.listening = false;
  const box = $('#riText');
  const prevDraft = box ? box.value : '';
  if (box) box.value = '';
  run.lastSyncedAsr = '';
  const skipMarker = run.language === 'en' ? '(Skipped this question)' : SKIP_MARKER_ZH;
  const prevMessagesLen = run.messages.length;
  run.messages.push({ role: 'candidate', content: skipMarker, round: run.currentRound });
  updateLiveSubtitle('', '');
  const sysP = riMsg('sys', t('mock.room.sysSkipped'));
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
    btn.textContent = next ? t('mock.room.subOn') : t('mock.room.subOff');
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
    toast(t('mock.toast.autoUnmuted'));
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
  if (run.paused) { toast(t('mock.toast.pausedAnswer')); return; }
  if (run.speaking && !run.listening) { interruptInterviewer(); return; }
  if (run.textOnly) {
    const tb = $('#riText');
    if (tb && !tb.disabled) { try { tb.focus(); } catch (e) {} }
    toast(t('mock.toast.textOnlyHint'));
    return;
  }
  if (!run.audioReady) { toast(t('mock.toast.voiceNotReady')); return; }
  if (!run.ready) { toast(t('mock.toast.waitInterviewer')); return; }
  if (run.muted) {
    toggleMockMute();
    toast(t('mock.toast.unmutedSpeak'));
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

onLocaleChange(() => {
  if (!ri || ri.closed) return;
  const run = ri;
  if (run.reportDone && run.reportData) {
    mountReportIntoDialog(run, run.reportData, Boolean(run.isHistory), () => {
      riPill(t('mock.pill.reported'), 'done');
      riSetStatusSafe(run, run.isHistory ? t('mock.status.historyReport') : t('mock.status.liveReport'));
    });
    return;
  }
  if (run.reportSkipped) {
    mountSkippedSummaryIntoDialog(run);
    return;
  }
  if (run.reportErrorMsg) {
    mountReportErrorIntoDialog(run, run.reportErrorMsg, run.reportErrorRetry);
    return;
  }
  if (run.summaryRequested || run.loadingPhase === 'history') {
    const phaseMsg = run.loadingPhase === 'history'
      ? t('mock.history.loading')
      : run.loadingPhase === 'writing'
        ? t('mock.report.loadingPhaseWriting')
        : t('mock.report.loadingPhaseStart');
    mountReportLoadingIntoDialog(run, phaseMsg);
    return;
  }
  const sess = $('#riSession');
  if (sess) sess.textContent = run.sessionId ? t('mock.sessionNum', { id: run.sessionId }) : t('mock.room.sessionNone');
  const subTgl = $('#riSubToggle');
  if (subTgl) subTgl.textContent = run.showSubtitle ? t('mock.room.subOn') : t('mock.room.subOff');
  const muteLbl = $('#riMuteBtn span');
  if (muteLbl) muteLbl.textContent = run.muted ? t('mock.room.unmute') : t('mock.room.mute');
  const swBtn = $('#riMicSwitchBtn');
  if (swBtn && run.micDeviceLabel) swBtn.title = t('mock.room.currentMicTitle', { label: run.micDeviceLabel });
  paintRoomStatic(run);
  riSync();
  refreshLiveSubtitle(run);
});
