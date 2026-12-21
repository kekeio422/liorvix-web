// Interview evaluation report renderer: SVG 6-axis radar chart, verdict, committee,
// highlights, action plan, collapsible transcript replay, and 1-10 realism feedback submission.
import { $, esc, toast } from './ui.js';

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

function radarSvgHTML(dims) {
  if (!Array.isArray(dims) || dims.length < 3) return '';
  const cx = 130, cy = 120, rMax = 80, n = dims.length;
  const pointAt = (i, ratio) => {
    const a = (-Math.PI / 2) + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * rMax * ratio, cy + Math.sin(a) * rMax * ratio];
  };
  const rings = [0.25, 0.5, 0.75, 1].map((lv) => '<polygon points="' + dims.map((_, i) => pointAt(i, lv).map((v) => v.toFixed(1)).join(',')).join(' ') + '" class="rad-ring"/>').join('');
  const axes = dims.map((d, i) => {
    const [x2, y2] = pointAt(i, 1);
    const [lx, ly] = pointAt(i, 1.22);
    const anchor = Math.abs(lx - cx) < 10 ? 'middle' : (lx > cx ? 'start' : 'end');
    return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" class="rad-axis"/>'
      + '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="' + anchor + '" class="rad-lbl">' + esc(String(d.dimension || '').slice(0, 8)) + '</text>';
  }).join('');
  const dataPts = dims.map((d, i) => pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100).map((v) => v.toFixed(1)).join(',')).join(' ');
  const dots = dims.map((d, i) => {
    const [dx, dy] = pointAt(i, Math.max(0, Math.min(100, Number(d && d.score) || 0)) / 100);
    return '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="3.5" class="rad-dot"/>';
  }).join('');
  return '<svg viewBox="0 0 260 240" class="ri-radar-svg" role="img" aria-label="六维能力雷达图">' + rings + axes + '<polygon points="' + dataPts + '" class="rad-poly"/>' + dots + '</svg>';
}

function feedbackBoxHTML(sessionId, feedbackState) {
  if (!sessionId) return '';
  const score = feedbackState ? feedbackState.score : 8;
  const submitted = feedbackState && feedbackState.submitted;
  const status = feedbackState && feedbackState.status;
  if (submitted) {
    return '<section class="rirepsec ri-fb-done"><h4>面试真实度反馈</h4>'
      + '<p>感谢反馈！你的评分 <b>' + esc(String(score)) + '/10</b> 已记录'
      + (status === 'pending_review' ? '（低于 6 分已自动进入教研人工审查队列）' : '（高真实度样本已保留用于持续优化）')
      + '。</p></section>';
  }
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
    '<button type="button" class="ri-fb-num' + (n === score ? ' on' : '') + '" data-fb-score="' + n + '">' + n + '</button>'
  )).join('');
  return '<section class="rirepsec ri-fb-box"><h4>面试真实度反馈（闭环校准）</h4>'
    + '<p class="ri-fb-sub">这场面试的问题风格、追问深度贴近该目标公司吗？评分低于 6 分将进入人工审查队列。</p>'
    + '<div class="ri-fb-nums" role="group" aria-label="真实度评分">' + nums + '</div>'
    + '<textarea class="ri-fb-txt" id="riFbText" rows="2" placeholder="可选：补充哪轮追问最像或不像真实面试（最多 2000 字）">' + esc((feedbackState && feedbackState.text) || '') + '</textarea>'
    + '<div class="ri-fb-acts"><button type="button" class="btn-dark" data-fb-submit>提交真实度反馈</button></div></section>';
}

function transcriptHTML(messages) {
  if (!Array.isArray(messages) || !messages.length) return '';
  const rows = messages.map((m) => {
    const role = m.role === 'candidate' || m.role === 'user' ? 'me' : 'ai';
    const who = m.interviewerName || (role === 'me' ? '候选人' : '面试官');
    return '<div class="ri-tr-row ' + role + '"><b>' + esc(who) + '</b><p>' + esc(m.content || '') + '</p></div>';
  }).join('');
  return '<section class="rirepsec"><details class="ri-tr-details"><summary>展开完整对话记录（' + messages.length + ' 条）</summary><div class="ri-tr-list">' + rows + '</div></details></section>';
}

export function buildReportHTML(report, options = {}) {
  const verdict = (report && report.verdict) || {};
  const radar = report && Array.isArray(report.radar) ? report.radar : [];
  const plan = (report && report.actionPlan) || {};
  const highlights = (report && report.highlights) || {};
  const committee = Array.isArray(report && report.committee) ? report.committee : [];
  const grade = verdict.grade ? esc(verdict.grade) : '—';
  const hire = verdict.hireLevel ? esc(verdict.hireLevel) : (verdict.pass ? '通过' : '待提升');
  const headline = verdict.headline ? esc(verdict.headline) : '这场模拟面试已完成';
  const vote = verdict.vote ? esc(verdict.vote) : (verdict.pass ? 'PASS' : 'NEEDS WORK');
  const rawOverall = typeof options.overallScore === 'number' ? options.overallScore : verdict.overallScore;
  const overall = typeof rawOverall === 'number' ? rawOverall + ' 分' : '';

  let html = '<div class="rirephead"><div class="rirepgrade' + (verdict.pass ? ' pass' : '') + '"><b>' + grade + '</b><span>' + hire + '</span></div>'
    + '<div class="rirepv"><span class="rirepbadge">' + (options.isHistory ? '历史面试报告' : '全真面试报告') + (overall ? ' · ' + esc(overall) : '') + '</span>'
    + '<h3>' + headline + '</h3><p>委员会结论 · ' + vote + '</p></div></div>';

  if (committee.length) {
    html += '<section class="rirepsec"><h4>面试委员会评估</h4><div class="ri-comm">'
      + committee.map((c) => {
        const who = [c.name || c.role || '面试官', c.roleLabel || ''].filter(Boolean).join(' · ');
        const badge = [c.grade || '', c.attitude || c.verdict || ''].filter(Boolean).join(' · ');
        const body = c.comment || c.note || '';
        const tags = Array.isArray(c.tags) && c.tags.length
          ? '<div class="ri-comm-tags">' + c.tags.map((t) => '<span class="ms-badge">' + esc(t) + '</span>').join(' ') + '</div>'
          : '';
        return '<div class="ri-comm-item"><div class="ri-comm-top"><b>' + esc(who) + '</b>'
          + (badge ? ' <span class="ms-badge">' + esc(badge) + '</span>' : '') + '</div>'
          + tags
          + (body ? '<p>' + esc(body) + '</p>' : '') + '</div>';
      }).join('')
      + '</div></section>';
  }

  html += '<section class="rirepsec"><h4>六维能力评估</h4><div class="ri-rad-grid">'
    + (radar.length >= 3 ? '<div class="ri-rad-chart">' + radarSvgHTML(radar) + '</div>' : '')
    + '<div class="riradar">' + (radar.length ? radar.map((d, ix) => {
      let score = Number(d && d.score); if (!isFinite(score)) score = 0; score = Math.max(0, Math.min(100, Math.round(score)));
      return '<div class="rirow"><span class="rinum">' + ('0' + (ix + 1)).slice(-2) + '</span>'
        + '<div class="riname"><b>' + esc(d && d.dimension ? d.dimension : '维度') + '</b><span>' + esc(d && d.diagnosis ? d.diagnosis : '') + '</span></div>'
        + '<div class="ribar"><i style="width:' + score + '%"></i></div><span class="riscore">' + score + '</span></div>';
    }).join('') : '<p class="rirepempty">暂无分项雷达评分。</p>') + '</div></div></section>';

  if (highlights.best || (Array.isArray(highlights.mistakes) && highlights.mistakes.length)) {
    const best = highlights.best || null;
    const bestDesc = best
      ? [best.reason, best.scene, best.effect, best.coach ? ('教练点评：' + best.coach) : ''].filter(Boolean).join(' ')
      : '';
    html += '<section class="rirepsec"><h4>高光与失误复盘</h4><div class="ri-hl-grid">'
      + (best && best.title ? '<div class="ri-hl good"><b>最亮眼回答：' + esc(best.title) + '</b><p>' + esc(bestDesc) + '</p></div>' : '')
      + (Array.isArray(highlights.mistakes) && highlights.mistakes.length
        ? '<div class="ri-hl warn"><b>关键失分点</b><ul>' + highlights.mistakes.map((m) => {
          if (typeof m === 'string') return '<li>' + esc(m) + '</li>';
          const parts = [m.title || m.issue || '', m.scene || '', m.consequence || '', m.coach ? ('建议：' + m.coach) : ''].filter(Boolean);
          return '<li>' + esc(parts.join(' — ')) + '</li>';
        }).join('') + '</ul></div>'
        : '')
      + '</div></section>';
  }

  const groups = [['immediate', '立刻要做'], ['practice', '专项练习'], ['reading', '阅读建议']];
  const planHTML = groups.map((g) => {
    const list = plan && Array.isArray(plan[g[0]]) ? plan[g[0]] : [];
    return list.length ? '<div class="riplangroup"><h5>' + g[1] + '</h5><ul>' + list.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul></div>' : '';
  }).join('');
  html += '<section class="rirepsec"><h4>下一步行动计划</h4><div class="riplan">' + (planHTML || '<p class="rirepempty">暂无额外行动建议。</p>') + '</div></section>';
  if (options.messages && options.messages.length) html += transcriptHTML(options.messages);
  html += feedbackBoxHTML(options.sessionId, options.feedbackState);
  html += '<div class="rirepfoot">' + (options.isHistory ? '' : '<button class="btn-ghost" type="button" data-riagain>再面一次</button>') + '<button class="btn-dark" type="button" data-riclose>关闭报告</button></div>';
  return html;
}

export function bindReportFeedbackEvents(container, getSessionId, onSubmitted) {
  if (!container || container.dataset.fbBound === '1') return;
  container.dataset.fbBound = '1';
  let curScore = 8;
  container.addEventListener('click', (e) => {
    const numBtn = e.target.closest('[data-fb-score]');
    if (numBtn) {
      curScore = Number(numBtn.dataset.fbScore) || 8;
      container.querySelectorAll('[data-fb-score]').forEach((b) => { b.classList.toggle('on', Number(b.dataset.fbScore) === curScore); });
      return;
    }
    if (e.target.closest('[data-fb-submit]')) {
      const sid = getSessionId();
      if (!sid || !window.LXR || typeof window.LXR.interviewFeedback !== 'function') return;
      const txtEl = container.querySelector('#riFbText');
      const feedbackText = txtEl ? String(txtEl.value || '').trim() : '';
      const submitBtn = container.querySelector('[data-fb-submit]');
      if (submitBtn) submitBtn.disabled = true;
      window.LXR.interviewFeedback({ sessionId: Number(sid), realismScore: curScore, feedbackText })
        .then((res) => { toast('真实度反馈已提交'); onSubmitted({ score: curScore, text: feedbackText, submitted: true, status: res && res.status }); })
        .catch((err) => { if (submitBtn) submitBtn.disabled = false; toast(riErrorText(err)); });
    }
  });
}

export function mountReportIntoDialog(run, report, isHistory, onAfterRender) {
  const box = $('#riRep'); if (!box) return;
  const renderNow = () => {
    box.innerHTML = buildReportHTML(report, {
      isHistory,
      sessionId: run.sessionId,
      overallScore: typeof run.overallScore === 'number' ? run.overallScore : undefined,
      messages: run.messages || report.messages || [],
      feedbackState: run.feedbackState || null,
    });
  };
  renderNow();
  bindReportFeedbackEvents(box, () => run.sessionId, (fbState) => { run.feedbackState = fbState; renderNow(); });
  box.hidden = false;
  const dlg = $('#riDlg'); if (dlg) dlg.classList.add('reported');
  if (typeof onAfterRender === 'function') onAfterRender();
  if (box.scrollTop) box.scrollTop = 0;
}

export function mountSkippedSummaryIntoDialog() {
  const box = $('#riRep'); if (!box) return;
  box.innerHTML = '<div class="rirephead"><div class="rirepgrade"><b>—</b><span>未出报告</span></div>'
    + '<div class="rirepv"><span class="rirepbadge">本次已结束</span>'
    + '<h3>本次模拟尚未提交有效作答，暂未生成评分报告</h3>'
    + '<p>未消耗评估报告生成额度；可重新开始一场模拟或返回面试准备台调整设备与配置。</p></div></div>'
    + '<div class="rirepfoot"><button class="btn-ghost" type="button" data-riagain>再面一次</button>'
    + '<button class="btn-dark" type="button" data-riclose>返回准备台</button></div>';
  box.hidden = false;
  const dlg = $('#riDlg'); if (dlg) dlg.classList.add('reported');
}
