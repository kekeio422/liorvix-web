// Interview evaluation report & post-interview debrief studio renderer:
// Full-page editorial layout aligned with Liorvix theme tokens (Obsidian / Warm Alabaster / Electric Lime),
// identity, covering: full evaluation report (Committee + Training Coach tabs, SVG 6-axis radar,
// verdict stats, committee key moments, highlights, 3-column action plan, annotated transcript,
// 1-10 realism feedback), skipped/ended-early debrief view, generating state, and retry error state.
import { $, esc, toast } from './ui.js';
import { t, isEn, fmtNum } from './i18n-mod.js';

function typeLabelOf(type) {
  if (type === 'mixed') return t('mock.type.mixed');
  if (type === 'technical') return t('mock.type.technical');
  if (type === 'behavioral') return t('mock.type.behavioral');
  if (type === 'hr') return t('mock.type.hr');
  if (type === 'case') return t('mock.type.case');
  return '';
}

const SKIP_MARKER_ZH = '\uff08\u8df3\u8fc7\u672c\u9898\uff09';
const SKIP_MARKERS = new Set([SKIP_MARKER_ZH, '(Skipped this question)']);

export function riErrorText(error) {
  const st = error && error.status;
  const raw = (error && (error.serverMessage || error.message)) || '';
  if (st === 402) return raw || t('mock.err.credits');
  if (st === 403) return raw || t('mock.err.forbidden');
  if (st === 409) return raw || t('mock.err.conflict');
  if (st === 429) return raw || t('mock.err.rateLimit');
  if (st >= 500) return t('mock.err.server', { status: st });
  return raw || t('mock.err.network');
}

function fmtDuration(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
}

function gradeTone(grade) {
  const g = String(grade || '').trim().toUpperCase();
  if (g.startsWith('S') || g.startsWith('A')) return 'is-a';
  if (g.startsWith('B')) return 'is-b';
  if (g.startsWith('C')) return 'is-c';
  if (g.startsWith('D') || g.startsWith('F')) return 'is-d';
  return 'is-n';
}

function scoreToGrade(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return '—';
  if (n >= 90) return 'A+';
  if (n >= 82) return 'A';
  if (n >= 75) return 'B+';
  if (n >= 68) return 'B';
  if (n >= 60) return 'C+';
  if (n >= 50) return 'C';
  return 'D';
}

function gradeToFallbackScore(grade) {
  const g = String(grade || '').trim().toUpperCase();
  if (g === 'S' || g === 'A+') return 95;
  if (g === 'A') return 88;
  if (g === 'A-') return 83;
  if (g === 'B+') return 78;
  if (g === 'B') return 72;
  if (g === 'B-') return 66;
  if (g === 'C+') return 62;
  if (g === 'C') return 55;
  if (g === 'D' || g === 'F') return 40;
  return 0;
}

function gradeRingHTML(grade, rawOverall) {
  const pct = typeof rawOverall === 'number' && Number.isFinite(rawOverall)
    ? Math.max(0, Math.min(100, Math.round(rawOverall)))
    : gradeToFallbackScore(grade);
  const r = 46;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct / 100);
  return '<div class="rirep-grade-box ' + gradeTone(grade) + '">'
    + '<div class="rirep-ring">'
    + '<svg viewBox="0 0 108 108" aria-hidden="true">'
    + '<circle class="rirep-ring-bg" cx="54" cy="54" r="' + r + '"/>'
    + '<circle class="rirep-ring-fg" cx="54" cy="54" r="' + r + '" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"/>'
    + '</svg>'
    + '<div class="rirep-ring-in">'
    + '<b>' + esc(grade) + '</b>'
    + (typeof rawOverall === 'number' ? '<span class="rirep-grade-score">' + esc(String(Math.round(rawOverall))) + ' / 100</span>' : '')
    + '</div>'
    + '</div>'
    + '<span class="rirep-grade-lbl">' + esc(t('mock.report.overallGrade')) + '</span>'
    + '</div>';
}

function computeSessionMeta(options = {}) {
  const msgs = Array.isArray(options.messages) ? options.messages : [];
  let validAnswers = 0;
  let skippedAnswers = 0;
  let totalChars = 0;
  let questions = 0;
  msgs.forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const text = String(m.content || '').trim();
    if (m.role === 'candidate' || m.role === 'user') {
      if (SKIP_MARKERS.has(text)) skippedAnswers += 1;
      else if (text) {
        validAnswers += 1;
        totalChars += text.length;
      }
    } else if (m.role === 'interviewer' || m.role === 'assistant') {
      if (text) questions += 1;
    }
  });
  const jobTitle = String(options.jobTitle || '').trim();
  const company = String(options.company || '').trim();
  const mode = options.mode === 'gauntlet'
    ? t('mock.mode.gauntletRounds', { n: Math.max(2, Number(options.totalRounds) || 2) })
    : t('mock.mode.singleShort');
  const effLang = options.language === 'en' ? 'en' : (options.language === 'zh' ? 'zh' : (isEn() ? 'en' : 'zh'));
  const lang = effLang === 'en' ? t('mock.lang.en') : t('mock.lang.zh');
  const typeLabel = typeLabelOf(options.interviewType);
  const durationSec = typeof options.durationSec === 'number' && Number.isFinite(options.durationSec)
    ? options.durationSec
    : null;
  return {
    jobTitle,
    company,
    mode,
    lang,
    typeLabel,
    durationSec,
    validAnswers,
    skippedAnswers,
    totalChars,
    questions,
    sessionId: options.sessionId || null,
  };
}

function topbarHTML({ badge, title, subtitle, showPrint, showAgain }) {
  const iconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<rect x="8" y="2" width="8" height="4" rx="1"/>'
    + '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>'
    + '<path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/></svg>';
  const printSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>'
    + '<rect x="6" y="14" width="12" height="8"/></svg>';
  const backSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';
  const moonSvg = '<svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z"/></svg>';
  const sunSvg = '<svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.4v2M12 19.6v2M2.4 12h2M19.6 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/></svg>';
  const isDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
  const themeLbl = esc(t(isDark ? 'nav.themeToLight' : 'nav.themeToDark'));
  return '<header class="rirep-topbar"><div class="rirep-topbar-in">'
    + '<div class="rirep-tb-l">'
    + '<span class="rirep-tb-ico">' + iconSvg + '</span>'
    + '<div class="rirep-tb-tx">'
    + '<div class="rirep-tb-line"><b>' + esc(title) + '</b>'
    + (badge ? '<span class="rirep-tb-badge">' + esc(badge) + '</span>' : '')
    + '</div>'
    + (subtitle ? '<p class="rirep-tb-sub">' + esc(subtitle) + '</p>' : '')
    + '</div></div>'
    + '<div class="rirep-topbar-acts">'
    + '<button type="button" class="rir-themebtn" data-theme-toggle aria-label="' + themeLbl + '" title="' + themeLbl + '">' + moonSvg + sunSvg + '</button>'
    + (showPrint ? '<button type="button" class="rirep-tbtn" data-ri-print>' + printSvg + '<span>' + esc(t('mock.report.printExport')) + '</span></button>' : '')
    + (showAgain ? '<button type="button" class="rirep-tbtn" data-riagain>' + esc(t('mock.report.retryInterview')) + '</button>' : '')
    + '<button type="button" class="rirep-tbtn primary" data-ri-back>' + backSvg + '<span>' + esc(t('mock.report.backToSetup')) + '</span></button>'
    + '</div></div></header>';
}

function radarSvgHTML(dims) {
  if (!Array.isArray(dims) || dims.length < 3) return '';
  const cx = 140, cy = 126, rMax = 84, n = dims.length;
  const pointAt = (i, ratio) => {
    const a = (-Math.PI / 2) + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * rMax * ratio, cy + Math.sin(a) * rMax * ratio];
  };
  const rings = [0.25, 0.5, 0.75, 1].map((lv) => (
    '<polygon points="' + dims.map((_, i) => pointAt(i, lv).map((v) => v.toFixed(1)).join(',')).join(' ') + '" class="rad-ring"/>'
  )).join('');
  const axes = dims.map((d, i) => {
    const [x2, y2] = pointAt(i, 1);
    const [lx, ly] = pointAt(i, 1.24);
    const anchor = Math.abs(lx - cx) < 10 ? 'middle' : (lx > cx ? 'start' : 'end');
    const dimText = String(d.dimension || '');
    const shortDim = /[\u4e00-\u9fff]/.test(dimText)
      ? dimText.slice(0, 8)
      : (dimText.length > 16 ? dimText.slice(0, 15) + '…' : dimText);
    return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" class="rad-axis"/>'
      + '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="' + anchor + '" class="rad-lbl">' + esc(shortDim) + '</text>';
  }).join('');
  const dataPts = dims.map((d, i) => pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100).map((v) => v.toFixed(1)).join(',')).join(' ');
  const dots = dims.map((d, i) => {
    const [dx, dy] = pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100);
    return '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="4" class="rad-dot"/>';
  }).join('');
  return '<svg viewBox="0 0 280 252" class="ri-radar-svg" role="img" aria-label="' + esc(t('mock.report.radarAria')) + '">' + rings + axes + '<polygon points="' + dataPts + '" class="rad-poly"/>' + dots + '</svg>';
}

function feedbackBoxHTML(sessionId, feedbackState) {
  if (!sessionId) return '';
  const score = feedbackState ? feedbackState.score : 8;
  const submitted = feedbackState && feedbackState.submitted;
  const status = feedbackState && feedbackState.status;
  if (submitted) {
    const scoreTok = String(score) + '/10';
    const doneMsg = esc(t(status === 'pending_review' ? 'mock.report.fbDoneLow' : 'mock.report.fbDoneHigh', { score: String(score) }))
      .replace(esc(scoreTok), '<b>' + esc(scoreTok) + '</b>');
    return '<section class="rirepsec ri-fb-done">'
      + '<div class="rirep-card ri-fb-card done">'
      + '<h4>' + esc(t('mock.report.fbTitle')) + '</h4>'
      + '<p>' + doneMsg + '</p></div></section>';
  }
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
    '<button type="button" class="ri-fb-num' + (n === score ? ' on' : '') + '" data-fb-score="' + n + '">' + n + '</button>'
  )).join('');
  return '<section class="rirepsec ri-fb-box">'
    + '<div class="rirep-card ri-fb-card">'
    + '<div class="ri-fb-head"><div><h4>' + esc(t('mock.report.fbTitle')) + '</h4>'
    + '<p class="ri-fb-sub">' + esc(t('mock.report.fbSub')) + '</p></div>'
    + '<span class="ri-fb-tag">' + esc(t('mock.report.fbTag')) + '</span></div>'
    + '<div class="ri-fb-nums" role="group" aria-label="' + esc(t('mock.report.fbAria')) + '">' + nums + '</div>'
    + '<div class="ri-fb-scale"><span>' + esc(t('mock.report.fbScaleLow')) + '</span><span>' + esc(t('mock.report.fbScaleHigh')) + '</span></div>'
    + '<textarea class="ri-fb-txt" id="riFbText" rows="2" placeholder="' + esc(t('mock.report.fbPlaceholder')) + '">' + esc((feedbackState && feedbackState.text) || '') + '</textarea>'
    + '<div class="ri-fb-acts"><button type="button" class="rirep-cta-dark" data-fb-submit>' + esc(t('mock.report.fbSubmit')) + '</button></div>'
    + '</div></section>';
}

function transcriptHTML(messages, annotations) {
  if (!Array.isArray(messages) || !messages.length) return '';
  const annMap = new Map();
  if (Array.isArray(annotations)) {
    annotations.forEach((a) => {
      if (!a || typeof a.msgIndex !== 'number') return;
      const list = annMap.get(a.msgIndex) || [];
      list.push(a);
      annMap.set(a.msgIndex, list);
    });
  }
  const rows = messages.map((m, idx) => {
    const role = m.role === 'candidate' || m.role === 'user' ? 'me' : 'ai';
    const who = m.interviewerName || (role === 'me' ? t('mock.role.candidate') : t('mock.role.interviewer'));
    const anns = annMap.get(idx) || [];
    const annHTML = anns.length
      ? '<div class="ri-tr-anns">' + anns.map((a) => (
        '<div class="ri-tr-ann"><span class="ri-tr-albl">' + esc(a.label || t('mock.report.annotation')) + '</span><span>' + esc(a.note || '') + '</span></div>'
      )).join('') + '</div>'
      : '';
    return '<div class="ri-tr-row ' + role + '"><b>' + esc(who) + '</b><p>' + esc(m.content || '') + '</p>' + annHTML + '</div>';
  }).join('');
  return '<section class="rirepsec"><div class="rirep-card ri-tr-card">'
    + '<details class="ri-tr-details"><summary>' + esc(t('mock.report.transcriptSummary', { n: fmtNum(messages.length) })) + '</summary>'
    + '<div class="ri-tr-list">' + rows + '</div></details></div></section>';
}

function coachViewHTML(report) {
  const highlights = (report && report.highlights) || {};
  const plan = (report && report.actionPlan) || {};
  const mistakes = Array.isArray(highlights.mistakes) ? highlights.mistakes : [];
  const practice = Array.isArray(plan.practice) ? plan.practice : [];
  const immediate = Array.isArray(plan.immediate) ? plan.immediate : [];
  const best = highlights.best && highlights.best.title ? highlights.best : null;

  let inner = '';
  if (best) {
    inner += '<div class="ri-coach-block good"><span class="ri-coach-k">' + esc(t('mock.coach.keepStrength')) + '</span>'
      + '<h5>' + esc(best.title) + '</h5>'
      + '<p>' + esc([best.reason, best.scene, best.effect, best.coach].filter(Boolean).join(' ')) + '</p></div>';
  }
  if (mistakes.length) {
    inner += '<div class="ri-coach-list"><span class="ri-coach-k">' + esc(t('mock.coach.fixMistakes')) + '</span>'
      + mistakes.map((m, idx) => {
        if (typeof m === 'string') {
          return '<div class="ri-coach-item"><span class="ri-coach-n">0' + (idx + 1) + '</span><div><p>' + esc(m) + '</p></div></div>';
        }
        return '<div class="ri-coach-item"><span class="ri-coach-n">0' + (idx + 1) + '</span><div>'
          + '<h5>' + esc(m.title || m.issue || t('mock.coach.improveFallback')) + '</h5>'
          + (m.scene ? '<p class="muted">' + esc(m.scene) + '</p>' : '')
          + (m.coach ? '<p class="tip">' + esc(t('mock.coach.advicePrefix')) + esc(m.coach) + '</p>' : '')
          + '</div></div>';
      }).join('') + '</div>';
  }
  const drills = immediate.concat(practice);
  if (drills.length) {
    inner += '<div class="ri-coach-drills"><span class="ri-coach-k">' + esc(t('mock.coach.nextDrills')) + '</span><ol>'
      + drills.map((d) => '<li>' + esc(d) + '</li>').join('')
      + '</ol></div>';
  }
  if (!inner) {
    inner = '<p class="rirepempty">' + esc(t('mock.coach.empty')) + '</p>';
  }
  return '<section class="rirepsec"><div class="rirep-card ri-coach-card">'
    + '<div class="ri-sec-head"><h4>' + esc(t('mock.coach.title')) + '</h4><span>' + esc(t('mock.coach.subtitle')) + '</span></div>'
    + inner + '</div></section>';
}

export function buildReportHTML(report, options = {}) {
  const verdict = (report && report.verdict) || {};
  const radar = report && Array.isArray(report.radar) ? report.radar : [];
  const plan = (report && report.actionPlan) || {};
  const highlights = (report && report.highlights) || {};
  const committee = Array.isArray(report && report.committee) ? report.committee : [];
  const annotations = Array.isArray(report && report.annotations) ? report.annotations : [];
  const rawOverall = typeof options.overallScore === 'number' ? options.overallScore : verdict.overallScore;
  const grade = verdict.grade ? String(verdict.grade) : (typeof rawOverall === 'number' ? scoreToGrade(rawOverall) : '—');
  const hire = verdict.hireLevel ? String(verdict.hireLevel) : (verdict.pass ? 'Hire' : 'Needs Work');
  const headline = verdict.headline ? String(verdict.headline) : t('mock.report.defaultHeadline');
  const vote = verdict.vote ? String(verdict.vote) : (verdict.pass ? 'PASS' : 'NEEDS WORK');
  const isPass = Boolean(verdict.pass);
  const meta = computeSessionMeta(options);
  const viewMode = options.reportView === 'coach' ? 'coach' : 'committee';
  const hasCoachContent = Boolean(
    (report && report.coach)
    || (Array.isArray(highlights.mistakes) && highlights.mistakes.length)
    || (Array.isArray(plan.practice) && plan.practice.length),
  );

  const subParts = [
    meta.jobTitle,
    meta.company,
    meta.sessionId ? t('mock.sessionNum', { id: meta.sessionId }) : '',
  ].filter(Boolean);

  let html = '<div class="rirep-shell">';
  html += topbarHTML({
    badge: options.isHistory ? t('mock.report.badgeHistory') : t('mock.report.badgeLive'),
    title: t('mock.report.topbarTitle'),
    subtitle: subParts.join(' · ') || t('mock.report.topbarSubFallback'),
    showPrint: true,
    showAgain: !options.isHistory,
  });

  html += '<main class="rirep-main">';

  if (hasCoachContent) {
    html += '<div class="rirep-tabs" role="tablist" aria-label="' + esc(t('mock.report.viewTabsAria')) + '">'
      + '<button type="button" role="tab" class="rirep-tab' + (viewMode === 'committee' ? ' on' : '') + '" data-rep-view="committee" aria-selected="' + (viewMode === 'committee' ? 'true' : 'false') + '">' + esc(t('mock.report.tabCommittee')) + '</button>'
      + '<button type="button" role="tab" class="rirep-tab' + (viewMode === 'coach' ? ' on' : '') + '" data-rep-view="coach" aria-selected="' + (viewMode === 'coach' ? 'true' : 'false') + '">' + esc(t('mock.report.tabCoach')) + '</button>'
      + '</div>';
  }

  // ===== Module 1: Verdict Hero =====
  const stats = [];
  if (meta.durationSec !== null && meta.durationSec > 0) stats.push({ k: t('mock.report.statDuration'), v: fmtDuration(meta.durationSec) });
  if (meta.validAnswers > 0) stats.push({ k: t('mock.report.statValidAnswers'), v: t('mock.report.statQuestionsVal', { n: fmtNum(meta.validAnswers) }) });
  if (meta.totalChars > 0) stats.push({ k: t('mock.report.statAnswerChars'), v: fmtNum(meta.totalChars) });
  if (committee.length > 0) stats.push({ k: t('mock.report.statPanelists'), v: t('mock.report.statPanelistsVal', { n: fmtNum(committee.length) }) });
  if (!stats.length && meta.jobTitle) stats.push({ k: t('mock.report.statTargetRole'), v: meta.jobTitle });

  html += '<section class="rirep-hero ' + (isPass ? 'is-pass' : 'is-warn') + '">'
    + '<div class="rirep-hero-top">'
    + '<div class="rirep-hero-l">'
    + '<span class="rirep-eyebrow">' + esc(options.isHistory ? t('mock.report.eyebrowHistory') : t('mock.report.eyebrowLive')) + '</span>'
    + '<h2 class="rirep-verdict-title">' + esc(isPass ? t('mock.report.verdictPass') : t('mock.report.verdictWarn')) + '</h2>'
    + '<div class="rirep-pills">'
    + '<span class="rirep-pill solid">' + esc(hire) + '</span>'
    + '<span class="rirep-pill">' + esc(t('mock.report.committeeVote', { vote })) + '</span>'
    + (meta.typeLabel ? '<span class="rirep-pill">' + esc(meta.typeLabel) + '</span>' : '')
    + '</div>'
    + '</div>'
    + gradeRingHTML(grade, rawOverall)
    + '</div>'
    + '<blockquote class="rirep-headline">' + esc(headline) + '</blockquote>'
    + (stats.length ? '<div class="rirep-stat-grid">' + stats.map((s) => (
      '<div class="rirep-stat"><b>' + esc(s.v) + '</b><span>' + esc(s.k) + '</span></div>'
    )).join('') + '</div>' : '')
    + (committee.length ? '<div class="rirep-panelists"><span class="rirep-panel-lbl">' + esc(t('mock.report.panelistsLabel')) + '</span><div class="rirep-panel-chips">'
      + committee.map((c) => {
        const name = String(c.name || c.role || t('mock.role.interviewer'));
        const co = c.company ? ' · ' + c.company : '';
        return '<span class="rirep-panel-chip"><i>' + esc(name.charAt(0).toUpperCase()) + '</i>' + esc(name + co) + '</span>';
      }).join('')
      + '</div></div>' : '')
    + '</section>';

  if (viewMode === 'coach') {
    html += coachViewHTML(report);
  } else {
    // ===== Module 2: Committee Reviews =====
    if (committee.length) {
      html += '<section class="rirepsec">'
        + '<div class="ri-sec-head"><h4>' + esc(t('mock.report.commTitle')) + '</h4><span>' + esc(t('mock.report.commSub')) + '</span></div>'
        + '<div class="ri-comm">'
        + committee.map((c) => {
          const name = String(c.name || c.role || t('mock.role.interviewer'));
          const sub = [c.company || '', c.round ? t('mock.roundN', { n: c.round }) : '', c.roleLabel || ''].filter(Boolean).join(' · ');
          const cGrade = c.grade ? String(c.grade) : '';
          const body = c.comment || c.note || '';
          const tags = [
            c.archetypeLabel ? '<span class="ri-tag accent">' + esc(c.archetypeLabel) + '</span>' : '',
            c.attitude || c.verdict ? '<span class="ri-tag solid">' + esc(c.attitude || c.verdict) + '</span>' : '',
            ...(Array.isArray(c.tags) ? c.tags.map((tg) => '<span class="ri-tag">' + esc(tg) + '</span>') : []),
          ].filter(Boolean).join('');
          const km = c.keyMoment && c.keyMoment.question
            ? '<div class="ri-km"><span class="ri-km-lbl">' + esc(t('mock.report.keyMoment')) + '</span>'
              + '<p class="ri-km-q"><b>' + esc(t('mock.report.kmQ')) + '</b>' + esc(c.keyMoment.question) + '</p>'
              + (c.keyMoment.answer ? '<p class="ri-km-a"><b>' + esc(t('mock.report.kmA')) + '</b>' + esc(c.keyMoment.answer) + '</p>' : '')
              + (c.keyMoment.note ? '<p class="ri-km-note">' + esc(c.keyMoment.note) + '</p>' : '')
              + '</div>'
            : '';
          return '<article class="ri-comm-item">'
            + '<div class="ri-comm-hd">'
            + '<span class="ri-comm-av">' + esc(name.charAt(0).toUpperCase()) + '</span>'
            + '<div class="ri-comm-id"><b>' + esc(name) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>'
            + (cGrade ? '<span class="ri-comm-grade ' + gradeTone(cGrade) + '">' + esc(cGrade) + '</span>' : '')
            + '</div>'
            + (tags ? '<div class="ri-comm-tags">' + tags + '</div>' : '')
            + (body ? '<p class="ri-comm-body">' + esc(body) + '</p>' : '')
            + km
            + '</article>';
        }).join('')
        + '</div></section>';
    }

    // ===== Module 3: 6-Axis Competency Assessment =====
    html += '<section class="rirepsec"><div class="rirep-card">'
      + '<div class="ri-sec-head"><h4>' + esc(t('mock.report.radarTitle')) + '</h4><span>' + esc(t('mock.report.radarSub')) + '</span></div>'
      + '<div class="ri-rad-grid">'
      + (radar.length >= 3 ? '<div class="ri-rad-chart">' + radarSvgHTML(radar) + '</div>' : '')
      + '<div class="riradar">' + (radar.length ? radar.map((d, ix) => {
        let score = Number(d && d.score); if (!isFinite(score)) score = 0; score = Math.max(0, Math.min(100, Math.round(score)));
        const dGrade = (d && d.grade) ? String(d.grade) : scoreToGrade(score);
        return '<div class="rirow"><span class="rinum">' + ('0' + (ix + 1)).slice(-2) + '</span>'
          + '<div class="riname"><div class="riname-top"><b>' + esc(d && d.dimension ? d.dimension : t('mock.report.dimFallback')) + '</b>'
          + '<em class="rigrade ' + gradeTone(dGrade) + '">' + esc(dGrade) + '</em></div>'
          + '<span>' + esc(d && d.diagnosis ? d.diagnosis : '') + '</span></div>'
          + '<div class="ribar"><i style="width:' + score + '%"></i></div><span class="riscore">' + score + '</span></div>';
      }).join('') : '<p class="rirepempty">' + esc(t('mock.report.radarEmpty')) + '</p>') + '</div></div></div></section>';

    // ===== Module 4: Highlights & Pitfalls =====
    if (highlights.best || (Array.isArray(highlights.mistakes) && highlights.mistakes.length)) {
      const best = highlights.best || null;
      const bestDesc = best
        ? [best.reason, best.scene, best.effect].filter(Boolean).join(' ')
        : '';
      html += '<section class="rirepsec">'
        + '<div class="ri-sec-head"><h4>' + esc(t('mock.report.hlTitle')) + '</h4><span>' + esc(t('mock.report.hlSub')) + '</span></div>'
        + '<div class="ri-hl-grid">'
        + (best && best.title
          ? '<div class="ri-hl good"><span class="ri-hl-k">' + esc(t('mock.report.hlBest')) + '</span><h5>' + esc(best.title) + '</h5>'
            + (bestDesc ? '<p>' + esc(bestDesc) + '</p>' : '')
            + (best.coach ? '<p class="ri-hl-coach">' + esc(t('mock.report.hlCoachNote')) + esc(best.coach) + '</p>' : '')
            + '</div>'
          : '')
        + (Array.isArray(highlights.mistakes) && highlights.mistakes.length
          ? '<div class="ri-hl warn"><span class="ri-hl-k">' + esc(t('mock.report.hlMistakes')) + '</span><ul>' + highlights.mistakes.map((m) => {
            if (typeof m === 'string') return '<li>' + esc(m) + '</li>';
            const title = m.title || m.issue || '';
            const detail = [m.scene || '', m.consequence || ''].filter(Boolean).join(' — ');
            return '<li>'
              + (title ? '<b>' + esc(title) + '</b>' : '')
              + (detail ? '<span>' + esc(detail) + '</span>' : '')
              + (m.coach ? '<em>' + esc(t('mock.report.hlAdvicePrefix')) + esc(m.coach) + '</em>' : '')
              + '</li>';
          }).join('') + '</ul></div>'
          : '')
        + '</div></section>';
    }

    // ===== Module 5: Next-Step Action Plan =====
    const groups = [
      ['immediate', t('mock.report.planImmediate'), 'terra'],
      ['practice', t('mock.report.planPractice'), 'sage'],
      ['reading', t('mock.report.planReading'), 'sand'],
    ];
    const planHTML = groups.map((g) => {
      const list = plan && Array.isArray(plan[g[0]]) ? plan[g[0]] : [];
      return list.length
        ? '<div class="riplangroup tone-' + g[2] + '"><h5>' + esc(g[1]) + '</h5><ul>'
          + list.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul></div>'
        : '';
    }).join('');
    html += '<section class="rirepsec"><div class="rirep-card">'
      + '<div class="ri-sec-head"><h4>' + esc(t('mock.report.planTitle')) + '</h4><span>' + esc(t('mock.report.planSub')) + '</span></div>'
      + '<div class="riplan">' + (planHTML || '<p class="rirepempty">' + esc(t('mock.report.planEmpty')) + '</p>') + '</div>'
      + '</div></section>';
  }

  // ===== Module 6: Full Transcript + Realism Feedback =====
  if (options.messages && options.messages.length) html += transcriptHTML(options.messages, annotations);
  html += feedbackBoxHTML(options.sessionId, options.feedbackState);

  // ===== Bottom Action Bar (single [data-riclose] preserved for E2E & user consistency) =====
  html += '<div class="rirepfoot">'
    + (options.isHistory ? '' : '<button class="rirep-cta-grad" type="button" data-riagain>' + esc(t('mock.report.retryInterview')) + '</button>')
    + '<button class="rirep-cta-dark" type="button" data-riclose>' + esc(t('mock.report.closeReport')) + '</button>'
    + '</div>';
  html += '</main></div>';
  return html;
}

export function bindReportFeedbackEvents(container, getSessionId, onSubmitted, onViewChange) {
  if (!container) return;
  container._onViewChange = typeof onViewChange === 'function' ? onViewChange : null;
  container._onFbSubmitted = typeof onSubmitted === 'function' ? onSubmitted : null;
  container._getSid = typeof getSessionId === 'function' ? getSessionId : null;
  if (container.dataset.fbBound === '1') return;
  container.dataset.fbBound = '1';
  let curScore = 8;
  container.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-rep-view]');
    if (viewBtn && typeof container._onViewChange === 'function') {
      container._onViewChange(viewBtn.dataset.repView === 'coach' ? 'coach' : 'committee');
      return;
    }
    if (e.target.closest('[data-ri-print]')) {
      try { window.print(); } catch (err) {}
      return;
    }
    const numBtn = e.target.closest('[data-fb-score]');
    if (numBtn) {
      curScore = Number(numBtn.dataset.fbScore) || 8;
      container.querySelectorAll('[data-fb-score]').forEach((b) => { b.classList.toggle('on', Number(b.dataset.fbScore) === curScore); });
      return;
    }
    if (e.target.closest('[data-fb-submit]')) {
      const sid = container._getSid ? container._getSid() : null;
      if (!sid || !window.LXR || typeof window.LXR.interviewFeedback !== 'function') return;
      const txtEl = container.querySelector('#riFbText');
      const feedbackText = txtEl ? String(txtEl.value || '').trim() : '';
      const submitBtn = container.querySelector('[data-fb-submit]');
      if (submitBtn) submitBtn.disabled = true;
      window.LXR.interviewFeedback({ sessionId: Number(sid), realismScore: curScore, feedbackText })
        .then((res) => {
          toast(t('mock.report.fbSubmittedToast'));
          if (typeof container._onFbSubmitted === 'function') {
            container._onFbSubmitted({ score: curScore, text: feedbackText, submitted: true, status: res && res.status });
          }
        })
        .catch((err) => {
          if (err && err.status === 409) {
            toast(t('mock.report.fbDuplicateToast'));
            if (typeof container._onFbSubmitted === 'function') {
              container._onFbSubmitted({ score: curScore, text: feedbackText, submitted: true, status: 'recorded' });
            }
            return;
          }
          if (submitBtn) submitBtn.disabled = false;
          toast(riErrorText(err));
        });
    }
  });
}

function enterReportShell() {
  const dlg = $('#riDlg');
  const mask = $('#riMask');
  const box = $('#riRep');
  if (box) box.hidden = false;
  if (dlg) dlg.classList.add('reported');
  if (mask) {
    mask.classList.add('is-report');
    mask.scrollTop = 0;
  }
}

export function mountReportIntoDialog(run, report, isHistory, onAfterRender) {
  const box = $('#riRep'); if (!box) return;
  run.reportView = run.reportView || 'committee';
  const durationSec = typeof run.durationSec === 'number'
    ? run.durationSec
    : (run.elapsedBase || run.timerResumedAt)
      ? Math.round(((run.elapsedBase || 0) + (run.timerResumedAt ? Date.now() - run.timerResumedAt : 0)) / 1000)
      : null;
  const renderNow = () => {
    box.innerHTML = buildReportHTML(report, {
      isHistory,
      sessionId: run.sessionId,
      overallScore: typeof run.overallScore === 'number' ? run.overallScore : undefined,
      messages: run.messages || report.messages || [],
      feedbackState: run.feedbackState || null,
      reportView: run.reportView,
      jobTitle: (run.j && run.j.title) || run.jobTitle || '',
      company: (run.j && (run.j.c || run.j.company)) || run.company || '',
      mode: run.mode,
      totalRounds: run.totalRounds,
      language: run.language,
      interviewType: run.interviewType,
      durationSec,
    });
  };
  renderNow();
  bindReportFeedbackEvents(
    box,
    () => run.sessionId,
    (fbState) => { run.feedbackState = fbState; renderNow(); },
    (nextView) => { run.reportView = nextView; renderNow(); },
  );
  enterReportShell();
  if (typeof onAfterRender === 'function') onAfterRender();
  if (box.scrollTop) box.scrollTop = 0;
}

export function mountReportLoadingIntoDialog(run, phaseText) {
  const box = $('#riRep'); if (!box) return;
  const j = (run && run.j) || {};
  const sub = [j.title || '', j.c || j.company || '', run && run.sessionId ? t('mock.sessionNum', { id: run.sessionId }) : ''].filter(Boolean).join(' · ');
  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: t('mock.report.loadingBadge'),
      title: t('mock.report.topbarTitle'),
      subtitle: sub || t('mock.report.loadingSub'),
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-state-card">'
    + '<div class="rirep-spinner" aria-hidden="true"></div>'
    + '<span class="rirep-state-pill">' + esc(t('mock.report.loadingPill')) + '</span>'
    + '<h2>' + esc(t('mock.report.loadingH2')) + '</h2>'
    + '<p id="riRepLoadingMsg">' + esc(phaseText || t('mock.report.loadingDesc')) + '</p>'
    + '</section></main></div>';
  enterReportShell();
}

export function mountReportErrorIntoDialog(run, message, onRetry) {
  const box = $('#riRep'); if (!box) return;
  const j = (run && run.j) || {};
  const sub = [j.title || '', j.c || j.company || '', run && run.sessionId ? t('mock.sessionNum', { id: run.sessionId }) : ''].filter(Boolean).join(' · ');
  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: t('mock.report.errBadge'),
      title: t('mock.report.topbarTitle'),
      subtitle: sub || t('mock.report.errSub'),
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-state-card is-err">'
    + '<div class="rirep-state-ico err" aria-hidden="true">!</div>'
    + '<span class="rirep-state-pill err">' + esc(t('mock.report.errPill')) + '</span>'
    + '<h2>' + esc(t('mock.report.errH2')) + '</h2>'
    + '<p>' + esc(message || t('mock.report.errDesc')) + '</p>'
    + '<div class="rirep-empty-acts">'
    + '<button type="button" class="rirep-cta-grad" id="riRepRetryBtn">' + esc(t('mock.report.errRetry')) + '</button>'
    + '<button type="button" class="rirep-cta-dark" data-riclose>' + esc(t('mock.report.errBack')) + '</button>'
    + '</div></section></main></div>';
  const retryBtn = box.querySelector('#riRepRetryBtn');
  if (retryBtn && typeof onRetry === 'function') {
    retryBtn.addEventListener('click', () => onRetry(), { once: true });
  }
  enterReportShell();
}

export function mountSkippedSummaryIntoDialog(run = null) {
  const box = $('#riRep'); if (!box) return;
  const j = (run && run.j) || {};
  const durationSec = run
    ? Math.round(((run.elapsedBase || 0) + (run.timerResumedAt ? Date.now() - run.timerResumedAt : 0)) / 1000)
    : 0;
  const meta = computeSessionMeta({
    messages: (run && run.messages) || [],
    jobTitle: j.title || '',
    company: j.c || j.company || '',
    mode: run && run.mode,
    totalRounds: run && run.totalRounds,
    language: run && run.language,
    interviewType: run && run.interviewType,
    sessionId: run && run.sessionId,
    durationSec,
  });
  const sub = [meta.jobTitle, meta.company, meta.sessionId ? t('mock.sessionNum', { id: meta.sessionId }) : ''].filter(Boolean).join(' · ');
  const answerVal = meta.skippedAnswers > 0
    ? t('mock.skipped.answersWithSkip', { skipped: fmtNum(meta.skippedAnswers) })
    : t('mock.skipped.answersZero');

  const checkSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  const replaySvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
  const noteSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/></svg>';

  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: t('mock.skipped.badge'),
      title: t('mock.skipped.topbarTitle'),
      subtitle: sub || t('mock.skipped.topbarSub'),
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-empty-hero">'
    + '<div class="rirep-empty-top">'
    + '<span class="rirep-empty-ico" aria-hidden="true">' + noteSvg + '</span>'
    + '<div class="rirep-empty-badges">'
    + '<span class="rirep-state-pill">' + esc(t('mock.skipped.badge')) + '</span>'
    + '<span class="rirep-safe-pill">' + checkSvg + ' ' + esc(t('mock.skipped.noCharge')) + '</span>'
    + '</div>'
    + '</div>'
    + '<h2>' + esc(t('mock.skipped.h2')) + '</h2>'
    + '<p class="rirep-empty-desc">' + esc(t('mock.skipped.desc')) + '</p>'
    + '<div class="rirep-stat-grid">'
    + '<div class="rirep-stat"><b>' + esc(meta.jobTitle || t('mock.skipped.roleFallback')) + '</b><span>' + esc(meta.company || t('mock.targetJobFallback')) + '</span></div>'
    + '<div class="rirep-stat"><b>' + esc(meta.mode) + '</b><span>' + esc([meta.lang, meta.typeLabel].filter(Boolean).join(' · ')) + '</span></div>'
    + '<div class="rirep-stat"><b>' + esc(fmtDuration(durationSec)) + '</b><span>' + esc(t('mock.skipped.statDuration')) + '</span></div>'
    + '<div class="rirep-stat"><b>' + esc(answerVal) + '</b><span>' + esc(t('mock.skipped.statAnswers')) + '</span></div>'
    + '</div>'
    + '<div class="rirep-empty-acts">'
    + '<button class="rirep-cta-grad" type="button" data-riagain>' + replaySvg + '<span>' + esc(t('mock.report.retryInterview')) + '</span></button>'
    + '<button class="rirep-cta-dark" type="button" data-riclose>' + esc(t('mock.skipped.backSetup')) + '</button>'
    + '</div>'
    + '</section>'
    + '<section class="rirep-guide">'
    + '<div class="ri-sec-head"><h4>' + esc(t('mock.skipped.guideTitle')) + '</h4><span>' + esc(t('mock.skipped.guideSub')) + '</span></div>'
    + '<div class="rirep-guide-grid">'
    + '<div class="rirep-guide-card"><span>01</span><h5>' + esc(t('mock.skipped.g1Title')) + '</h5><p>' + esc(t('mock.skipped.g1Desc')) + '</p></div>'
    + '<div class="rirep-guide-card"><span>02</span><h5>' + esc(t('mock.skipped.g2Title')) + '</h5><p>' + esc(t('mock.skipped.g2Desc')) + '</p></div>'
    + '<div class="rirep-guide-card"><span>03</span><h5>' + esc(t('mock.skipped.g3Title')) + '</h5><p>' + esc(t('mock.skipped.g3Desc')) + '</p></div>'
    + '</div></section>'
    + (meta.questions > 0 && run && Array.isArray(run.messages) && run.messages.length
      ? transcriptHTML(run.messages, [])
      : '')
    + '</main></div>';
  enterReportShell();
}
