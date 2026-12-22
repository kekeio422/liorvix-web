// Interview evaluation report & post-interview debrief studio renderer:
// Full-page editorial layout aligned with Liorvix theme tokens (Obsidian / Warm Alabaster / Electric Lime),
// identity, covering: full evaluation report (Committee + Training Coach tabs, SVG 6-axis radar,
// verdict stats, committee key moments, highlights, 3-column action plan, annotated transcript,
// 1-10 realism feedback), skipped/ended-early debrief view, generating state, and retry error state.
import { $, esc, toast } from './ui.js';

const TYPE_LABELS = {
  mixed: '综合能力考查',
  technical: '技术深挖',
  behavioral: '行为面（BQ）',
  hr: 'HR 终面',
  case: '案例面试',
};

const SKIP_MARKERS = new Set(['（跳过本题）', '(Skipped this question)']);

export function riErrorText(error) {
  const st = error && error.status;
  const raw = (error && (error.serverMessage || error.message)) || '';
  if (st === 402) return raw || '积分不足：请先前往积分页查看余额';
  if (st === 403) return raw || '当前账号没有面试权限';
  if (st === 409) return raw || '面试状态已更新，请重试';
  if (st === 429) return raw || '请求太频繁，请稍后再试';
  if (st >= 500) return '面试服务暂时不可用（HTTP ' + st + '）';
  return raw || '网络中断，请稍后重试';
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
    + '<span class="rirep-grade-lbl">综合评级</span>'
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
    ? (Math.max(2, Number(options.totalRounds) || 2) + ' 轮 Gauntlet')
    : '单轮专项';
  const lang = options.language === 'en' ? 'English' : '中文（普通话）';
  const typeLabel = TYPE_LABELS[options.interviewType] || '';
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
    + (showPrint ? '<button type="button" class="rirep-tbtn" data-ri-print>' + printSvg + '<span>导出 / 打印</span></button>' : '')
    + (showAgain ? '<button type="button" class="rirep-tbtn" data-riagain>再面一次</button>' : '')
    + '<button type="button" class="rirep-tbtn primary" data-ri-back>' + backSvg + '<span>返回备场台</span></button>'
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
    return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" class="rad-axis"/>'
      + '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="' + anchor + '" class="rad-lbl">' + esc(String(d.dimension || '').slice(0, 8)) + '</text>';
  }).join('');
  const dataPts = dims.map((d, i) => pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100).map((v) => v.toFixed(1)).join(',')).join(' ');
  const dots = dims.map((d, i) => {
    const [dx, dy] = pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100);
    return '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="4" class="rad-dot"/>';
  }).join('');
  return '<svg viewBox="0 0 280 252" class="ri-radar-svg" role="img" aria-label="六维能力雷达图">' + rings + axes + '<polygon points="' + dataPts + '" class="rad-poly"/>' + dots + '</svg>';
}

function feedbackBoxHTML(sessionId, feedbackState) {
  if (!sessionId) return '';
  const score = feedbackState ? feedbackState.score : 8;
  const submitted = feedbackState && feedbackState.submitted;
  const status = feedbackState && feedbackState.status;
  if (submitted) {
    return '<section class="rirepsec ri-fb-done">'
      + '<div class="rirep-card ri-fb-card done">'
      + '<h4>面试真实度反馈</h4>'
      + '<p>感谢反馈！你的评分 <b>' + esc(String(score)) + '/10</b> 已记录'
      + (status === 'pending_review' ? '（低于 6 分已自动进入教研人工审查队列）' : '（高真实度样本已保留用于持续优化）')
      + '。</p></div></section>';
  }
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
    '<button type="button" class="ri-fb-num' + (n === score ? ' on' : '') + '" data-fb-score="' + n + '">' + n + '</button>'
  )).join('');
  return '<section class="rirepsec ri-fb-box">'
    + '<div class="rirep-card ri-fb-card">'
    + '<div class="ri-fb-head"><div><h4>面试真实度反馈</h4>'
    + '<p class="ri-fb-sub">这场面试的问题风格、追问深度贴近该目标公司吗？评分低于 6 分将自动进入人工审查队列。</p></div>'
    + '<span class="ri-fb-tag">闭环校准</span></div>'
    + '<div class="ri-fb-nums" role="group" aria-label="真实度评分">' + nums + '</div>'
    + '<div class="ri-fb-scale"><span>1 · 不太像真实面试</span><span>10 · 非常贴近真实面试</span></div>'
    + '<textarea class="ri-fb-txt" id="riFbText" rows="2" placeholder="可选：补充哪轮追问最像或不像真实面试（最多 2000 字）">' + esc((feedbackState && feedbackState.text) || '') + '</textarea>'
    + '<div class="ri-fb-acts"><button type="button" class="rirep-cta-dark" data-fb-submit>提交真实度反馈</button></div>'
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
    const who = m.interviewerName || (role === 'me' ? '候选人' : '面试官');
    const anns = annMap.get(idx) || [];
    const annHTML = anns.length
      ? '<div class="ri-tr-anns">' + anns.map((a) => (
        '<div class="ri-tr-ann"><span class="ri-tr-albl">' + esc(a.label || '批注') + '</span><span>' + esc(a.note || '') + '</span></div>'
      )).join('') + '</div>'
      : '';
    return '<div class="ri-tr-row ' + role + '"><b>' + esc(who) + '</b><p>' + esc(m.content || '') + '</p>' + annHTML + '</div>';
  }).join('');
  return '<section class="rirepsec"><div class="rirep-card ri-tr-card">'
    + '<details class="ri-tr-details"><summary>展开完整对话记录（' + messages.length + ' 条）</summary>'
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
    inner += '<div class="ri-coach-block good"><span class="ri-coach-k">值得保留的优势表现</span>'
      + '<h5>' + esc(best.title) + '</h5>'
      + '<p>' + esc([best.reason, best.scene, best.effect, best.coach].filter(Boolean).join(' ')) + '</p></div>';
  }
  if (mistakes.length) {
    inner += '<div class="ri-coach-list"><span class="ri-coach-k">优先修正的失分项</span>'
      + mistakes.map((m, idx) => {
        if (typeof m === 'string') {
          return '<div class="ri-coach-item"><span class="ri-coach-n">0' + (idx + 1) + '</span><div><p>' + esc(m) + '</p></div></div>';
        }
        return '<div class="ri-coach-item"><span class="ri-coach-n">0' + (idx + 1) + '</span><div>'
          + '<h5>' + esc(m.title || m.issue || '待改进表达') + '</h5>'
          + (m.scene ? '<p class="muted">' + esc(m.scene) + '</p>' : '')
          + (m.coach ? '<p class="tip">教练建议：' + esc(m.coach) + '</p>' : '')
          + '</div></div>';
      }).join('') + '</div>';
  }
  const drills = immediate.concat(practice);
  if (drills.length) {
    inner += '<div class="ri-coach-drills"><span class="ri-coach-k">下一场前建议演练</span><ol>'
      + drills.map((d) => '<li>' + esc(d) + '</li>').join('')
      + '</ol></div>';
  }
  if (!inner) {
    inner = '<p class="rirepempty">本场报告暂无单独训练教练诊断，可切换回「招聘委员会评估」查看完整评分。</p>';
  }
  return '<section class="rirepsec"><div class="rirep-card ri-coach-card">'
    + '<div class="ri-sec-head"><h4>AI 私人教练复盘</h4><span>聚焦下一次提分的最短路径</span></div>'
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
  const headline = verdict.headline ? String(verdict.headline) : '这场模拟面试已完成';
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
    meta.sessionId ? ('会话 #' + meta.sessionId) : '',
  ].filter(Boolean);

  let html = '<div class="rirep-shell">';
  html += topbarHTML({
    badge: options.isHistory ? '历史报告' : '全真评估',
    title: 'AI 模拟面试 · 评估报告',
    subtitle: subParts.join(' · ') || '多维能力拆解与委员会复盘',
    showPrint: true,
    showAgain: !options.isHistory,
  });

  html += '<main class="rirep-main">';

  if (hasCoachContent) {
    html += '<div class="rirep-tabs" role="tablist" aria-label="报告视角">'
      + '<button type="button" role="tab" class="rirep-tab' + (viewMode === 'committee' ? ' on' : '') + '" data-rep-view="committee" aria-selected="' + (viewMode === 'committee' ? 'true' : 'false') + '">招聘委员会评估</button>'
      + '<button type="button" role="tab" class="rirep-tab' + (viewMode === 'coach' ? ' on' : '') + '" data-rep-view="coach" aria-selected="' + (viewMode === 'coach' ? 'true' : 'false') + '">AI 训练教练复盘</button>'
      + '</div>';
  }

  // ===== 模块一：总体结论 Hero =====
  const stats = [];
  if (meta.durationSec !== null && meta.durationSec > 0) stats.push({ k: '面试时长', v: fmtDuration(meta.durationSec) });
  if (meta.validAnswers > 0) stats.push({ k: '有效作答', v: meta.validAnswers + ' 题' });
  if (meta.totalChars > 0) stats.push({ k: '作答字数', v: String(meta.totalChars) });
  if (committee.length > 0) stats.push({ k: '评估委员', v: committee.length + ' 位' });
  if (!stats.length && meta.jobTitle) stats.push({ k: '目标岗位', v: meta.jobTitle });

  html += '<section class="rirep-hero ' + (isPass ? 'is-pass' : 'is-warn') + '">'
    + '<div class="rirep-hero-top">'
    + '<div class="rirep-hero-l">'
    + '<span class="rirep-eyebrow">' + (options.isHistory ? '历史面试评议' : '面试委员会评议结论') + '</span>'
    + '<h2 class="rirep-verdict-title">' + (isPass ? '综合评估通过 · 具备推进竞争力' : '本次表现有待强化 · 建议针对补练') + '</h2>'
    + '<div class="rirep-pills">'
    + '<span class="rirep-pill solid">' + esc(hire) + '</span>'
    + '<span class="rirep-pill">委员会投票 · ' + esc(vote) + '</span>'
    + (meta.typeLabel ? '<span class="rirep-pill">' + esc(meta.typeLabel) + '</span>' : '')
    + '</div>'
    + '</div>'
    + gradeRingHTML(grade, rawOverall)
    + '</div>'
    + '<blockquote class="rirep-headline">' + esc(headline) + '</blockquote>'
    + (stats.length ? '<div class="rirep-stat-grid">' + stats.map((s) => (
      '<div class="rirep-stat"><b>' + esc(s.v) + '</b><span>' + esc(s.k) + '</span></div>'
    )).join('') + '</div>' : '')
    + (committee.length ? '<div class="rirep-panelists"><span class="rirep-panel-lbl">参与面试官</span><div class="rirep-panel-chips">'
      + committee.map((c) => {
        const name = String(c.name || c.role || '面试官');
        const co = c.company ? ' · ' + c.company : '';
        return '<span class="rirep-panel-chip"><i>' + esc(name.charAt(0).toUpperCase()) + '</i>' + esc(name + co) + '</span>';
      }).join('')
      + '</div></div>' : '')
    + '</section>';

  if (viewMode === 'coach') {
    html += coachViewHTML(report);
  } else {
    // ===== 模块二：面试委员会评语 =====
    if (committee.length) {
      html += '<section class="rirepsec">'
        + '<div class="ri-sec-head"><h4>面试委员会评估</h4><span>逐轮面试官视角与关键问答摘录</span></div>'
        + '<div class="ri-comm">'
        + committee.map((c) => {
          const name = String(c.name || c.role || '面试官');
          const sub = [c.company || '', c.round ? ('第 ' + c.round + ' 轮') : '', c.roleLabel || ''].filter(Boolean).join(' · ');
          const cGrade = c.grade ? String(c.grade) : '';
          const body = c.comment || c.note || '';
          const tags = [
            c.archetypeLabel ? '<span class="ri-tag accent">' + esc(c.archetypeLabel) + '</span>' : '',
            c.attitude || c.verdict ? '<span class="ri-tag solid">' + esc(c.attitude || c.verdict) + '</span>' : '',
            ...(Array.isArray(c.tags) ? c.tags.map((t) => '<span class="ri-tag">' + esc(t) + '</span>') : []),
          ].filter(Boolean).join('');
          const km = c.keyMoment && c.keyMoment.question
            ? '<div class="ri-km"><span class="ri-km-lbl">关键时刻回放</span>'
              + '<p class="ri-km-q"><b>Q：</b>' + esc(c.keyMoment.question) + '</p>'
              + (c.keyMoment.answer ? '<p class="ri-km-a"><b>你的回答：</b>' + esc(c.keyMoment.answer) + '</p>' : '')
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

    // ===== 模块三：六维能力评估 =====
    html += '<section class="rirepsec"><div class="rirep-card">'
      + '<div class="ri-sec-head"><h4>六维能力评估</h4><span>结合岗位 JD、公司基因与简历分层标尺评分</span></div>'
      + '<div class="ri-rad-grid">'
      + (radar.length >= 3 ? '<div class="ri-rad-chart">' + radarSvgHTML(radar) + '</div>' : '')
      + '<div class="riradar">' + (radar.length ? radar.map((d, ix) => {
        let score = Number(d && d.score); if (!isFinite(score)) score = 0; score = Math.max(0, Math.min(100, Math.round(score)));
        const dGrade = (d && d.grade) ? String(d.grade) : scoreToGrade(score);
        return '<div class="rirow"><span class="rinum">' + ('0' + (ix + 1)).slice(-2) + '</span>'
          + '<div class="riname"><div class="riname-top"><b>' + esc(d && d.dimension ? d.dimension : '维度') + '</b>'
          + '<em class="rigrade ' + gradeTone(dGrade) + '">' + esc(dGrade) + '</em></div>'
          + '<span>' + esc(d && d.diagnosis ? d.diagnosis : '') + '</span></div>'
          + '<div class="ribar"><i style="width:' + score + '%"></i></div><span class="riscore">' + score + '</span></div>';
      }).join('') : '<p class="rirepempty">暂无分项雷达评分。</p>') + '</div></div></div></section>';

    // ===== 模块四：高光与失误复盘 =====
    if (highlights.best || (Array.isArray(highlights.mistakes) && highlights.mistakes.length)) {
      const best = highlights.best || null;
      const bestDesc = best
        ? [best.reason, best.scene, best.effect].filter(Boolean).join(' ')
        : '';
      html += '<section class="rirepsec">'
        + '<div class="ri-sec-head"><h4>高光与失误复盘</h4><span>定位最加分的瞬间与最影响通过率的短板</span></div>'
        + '<div class="ri-hl-grid">'
        + (best && best.title
          ? '<div class="ri-hl good"><span class="ri-hl-k">最亮眼回答</span><h5>' + esc(best.title) + '</h5>'
            + (bestDesc ? '<p>' + esc(bestDesc) + '</p>' : '')
            + (best.coach ? '<p class="ri-hl-coach">教练点评：' + esc(best.coach) + '</p>' : '')
            + '</div>'
          : '')
        + (Array.isArray(highlights.mistakes) && highlights.mistakes.length
          ? '<div class="ri-hl warn"><span class="ri-hl-k">关键失分点</span><ul>' + highlights.mistakes.map((m) => {
            if (typeof m === 'string') return '<li>' + esc(m) + '</li>';
            const title = m.title || m.issue || '';
            const detail = [m.scene || '', m.consequence || ''].filter(Boolean).join(' — ');
            return '<li>'
              + (title ? '<b>' + esc(title) + '</b>' : '')
              + (detail ? '<span>' + esc(detail) + '</span>' : '')
              + (m.coach ? '<em>建议：' + esc(m.coach) + '</em>' : '')
              + '</li>';
          }).join('') + '</ul></div>'
          : '')
        + '</div></section>';
    }

    // ===== 模块五：下一步行动计划 =====
    const groups = [
      ['immediate', '立刻要做', 'terra'],
      ['practice', '专项练习', 'sage'],
      ['reading', '延伸阅读', 'sand'],
    ];
    const planHTML = groups.map((g) => {
      const list = plan && Array.isArray(plan[g[0]]) ? plan[g[0]] : [];
      return list.length
        ? '<div class="riplangroup tone-' + g[2] + '"><h5>' + g[1] + '</h5><ul>'
          + list.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul></div>'
        : '';
    }).join('');
    html += '<section class="rirepsec"><div class="rirep-card">'
      + '<div class="ri-sec-head"><h4>下一步行动计划</h4><span>围绕本场暴露的薄弱点，按优先级逐项攻克</span></div>'
      + '<div class="riplan">' + (planHTML || '<p class="rirepempty">暂无额外行动建议。</p>') + '</div>'
      + '</div></section>';
  }

  // ===== 模块六：完整对话笔录 + 真实度反馈 =====
  if (options.messages && options.messages.length) html += transcriptHTML(options.messages, annotations);
  html += feedbackBoxHTML(options.sessionId, options.feedbackState);

  // ===== 底部主操作栏（保持单个 [data-riclose] 供 E2E 与用户一致操作） =====
  html += '<div class="rirepfoot">'
    + (options.isHistory ? '' : '<button class="rirep-cta-grad" type="button" data-riagain>再面一次</button>')
    + '<button class="rirep-cta-dark" type="button" data-riclose>关闭报告</button>'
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
          toast('真实度反馈已提交');
          if (typeof container._onFbSubmitted === 'function') {
            container._onFbSubmitted({ score: curScore, text: feedbackText, submitted: true, status: res && res.status });
          }
        })
        .catch((err) => {
          if (err && err.status === 409) {
            toast('本场面试的真实度反馈已记录');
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
  const sub = [j.title || '', j.c || j.company || '', run && run.sessionId ? ('会话 #' + run.sessionId) : ''].filter(Boolean).join(' · ');
  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: '生成中',
      title: 'AI 模拟面试 · 评估报告',
      subtitle: sub || '正在整理本场对话并生成评估',
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-state-card">'
    + '<div class="rirep-spinner" aria-hidden="true"></div>'
    + '<span class="rirep-state-pill">正在撰写多维评估报告</span>'
    + '<h2>面试官委员会正在合议评分…</h2>'
    + '<p id="riRepLoadingMsg">' + esc(phaseText || '正在汇总你的逐轮回答、计算六维能力雷达并生成针对性行动建议，通常需要 10–20 秒。') + '</p>'
    + '</section></main></div>';
  enterReportShell();
}

export function mountReportErrorIntoDialog(run, message, onRetry) {
  const box = $('#riRep'); if (!box) return;
  const j = (run && run.j) || {};
  const sub = [j.title || '', j.c || j.company || '', run && run.sessionId ? ('会话 #' + run.sessionId) : ''].filter(Boolean).join(' · ');
  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: '生成受阻',
      title: 'AI 模拟面试 · 评估报告',
      subtitle: sub || '本场面试记录已安全保存',
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-state-card is-err">'
    + '<div class="rirep-state-ico err" aria-hidden="true">!</div>'
    + '<span class="rirep-state-pill err">评估报告生成失败</span>'
    + '<h2>暂时未能完成本次评估报告</h2>'
    + '<p>' + esc(message || '服务繁忙或网络中断，你的面试对话记录已保存，可以直接重试，不会重复扣费。') + '</p>'
    + '<div class="rirep-empty-acts">'
    + '<button type="button" class="rirep-cta-grad" id="riRepRetryBtn">重新生成报告</button>'
    + '<button type="button" class="rirep-cta-dark" data-riclose>返回面试备场台</button>'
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
  const sub = [meta.jobTitle, meta.company, meta.sessionId ? ('会话 #' + meta.sessionId) : ''].filter(Boolean).join(' · ');
  const answerVal = meta.skippedAnswers > 0 ? ('0 题（跳过 ' + meta.skippedAnswers + ' 题）') : '0 题';

  const checkSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  const replaySvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
  const noteSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/></svg>';

  box.innerHTML = '<div class="rirep-shell">'
    + topbarHTML({
      badge: '本次已结束',
      title: 'AI 模拟面试 · 结束摘要',
      subtitle: sub || '未产生评分报告 · 未扣除报告额度',
      showPrint: false,
      showAgain: false,
    })
    + '<main class="rirep-main rirep-main-narrow">'
    + '<section class="rirep-empty-hero">'
    + '<div class="rirep-empty-top">'
    + '<span class="rirep-empty-ico" aria-hidden="true">' + noteSvg + '</span>'
    + '<div class="rirep-empty-badges">'
    + '<span class="rirep-state-pill">本次已结束</span>'
    + '<span class="rirep-safe-pill">' + checkSvg + ' 未消耗评估报告额度</span>'
    + '</div>'
    + '</div>'
    + '<h2>本次模拟尚未提交有效作答，暂未生成评分报告</h2>'
    + '<p class="rirep-empty-desc">系统需要至少收集到 1 轮你的语音或文字作答，才能生成六维能力雷达与面试官委员会评议。你可以直接重新开场，或返回备场台调整麦克风与面试配置。</p>'
    + '<div class="rirep-stat-grid">'
    + '<div class="rirep-stat"><b>' + esc(meta.jobTitle || '模拟岗位') + '</b><span>' + esc(meta.company || '目标岗位') + '</span></div>'
    + '<div class="rirep-stat"><b>' + esc(meta.mode) + '</b><span>' + esc([meta.lang, meta.typeLabel].filter(Boolean).join(' · ')) + '</span></div>'
    + '<div class="rirep-stat"><b>' + esc(fmtDuration(durationSec)) + '</b><span>本次持续时长</span></div>'
    + '<div class="rirep-stat"><b>' + esc(answerVal) + '</b><span>有效回答题数</span></div>'
    + '</div>'
    + '<div class="rirep-empty-acts">'
    + '<button class="rirep-cta-grad" type="button" data-riagain>' + replaySvg + '<span>再面一次</span></button>'
    + '<button class="rirep-cta-dark" type="button" data-riclose>返回准备台</button>'
    + '</div>'
    + '</section>'
    + '<section class="rirep-guide">'
    + '<div class="ri-sec-head"><h4>下次如何顺利出分？</h4><span>3 个快速检查项，确保整场模拟完整记录</span></div>'
    + '<div class="rirep-guide-grid">'
    + '<div class="rirep-guide-card"><span>01</span><h5>确认收音与字幕同步</h5><p>开始作答后留意右上角红色 REC 标识与下方实时字幕；若未检测到音量，点底部「切换麦克风」换个收音设备。</p></div>'
    + '<div class="rirep-guide-card"><span>02</span><h5>至少完整回答 1 题</h5><p>「跳过此问」只会换题而不计入评分样本；完成 1 题及以上实质作答后结束，即可产出完整雷达与点评。</p></div>'
    + '<div class="rirep-guide-card"><span>03</span><h5>支持随时打字提交</h5><p>环境嘈杂或不方便开麦时，可在底部文字框直接输入并按 Enter 提交，同样纳入完整评估体系。</p></div>'
    + '</div></section>'
    + (meta.questions > 0 && run && Array.isArray(run.messages) && run.messages.length
      ? transcriptHTML(run.messages, [])
      : '')
    + '</main></div>';
  enterReportShell();
}
