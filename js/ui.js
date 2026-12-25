import { K_MINI, K_SET, PPL, hooks, lookupCompanyLogo, lsGet, lsSet, state } from './state.js';
import { t, fmtNum } from './i18n-mod.js';
import { closeMobileNav, syncMobileNav } from './mobile-nav.js';

export const LAST_VIEW_KEY = 'lrx_last_view_v1';
const viewScroll = {};

export function $(s) {
  return document.querySelector(s);
}

export function $$(s) {
  return Array.prototype.slice.call(document.querySelectorAll(s));
}

export function key(j) {
  return j.c + '|' + j.title;
}

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* 队列 / 详情里那行「公司 · 城市 · 级别」：缺的字段直接不写，不留空分隔符 */
export function jobMetaLine(j) {
  return [j.c, j.city, j.level].filter((x) => x && x !== '—').map((x) => esc(x)).join(' · ');
}

export const SV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
export const IC = {
  pin: SV + '<path d="M12 21.2c4.2-4.5 7-8.2 7-11.6a7 7 0 1 0-14 0c0 3.4 2.8 7.1 7 11.6Z"/><circle cx="12" cy="9.6" r="2.6"/></svg>',
  brief: SV + '<rect x="2.8" y="7.2" width="18.4" height="13" rx="2.6"/><path d="M9 7.2V5.6A1.6 1.6 0 0 1 10.6 4h2.8A1.6 1.6 0 0 1 15 5.6v1.6"/><path d="M2.8 12.4h18.4"/></svg>',
  pay: SV + '<rect x="2.5" y="6.4" width="19" height="11.2" rx="2.6"/><circle cx="12" cy="12" r="2.5"/><path d="M6.2 9.4v5.2M17.8 9.4v5.2"/></svg>',
  cap: SV + '<path d="M2.6 8.6 12 4.2l9.4 4.4L12 13 2.6 8.6Z"/><path d="M6.6 10.8V15c0 1.6 2.4 2.8 5.4 2.8s5.4-1.2 5.4-2.8v-4.2"/><path d="M21.4 8.6v4.4"/></svg>',
  doc: SV + '<path d="M14.2 3.2H7.4a2.2 2.2 0 0 0-2.2 2.2v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14.2 3.2v5.4h4.6"/><path d="m9.4 14.6 1.9 1.9 3.4-3.8"/></svg>',
  scan: SV + '<path d="M4 8.4V6.4A2.4 2.4 0 0 1 6.4 4h2M15.6 4h2A2.4 2.4 0 0 1 20 6.4v2M20 15.6v2a2.4 2.4 0 0 1-2.4 2.4h-2M8.4 20h-2A2.4 2.4 0 0 1 4 17.6v-2"/><path d="m9.2 11.8 2 2 3.6-4"/></svg>',
  spark: SV + '<path d="M10.6 3.2 12.4 8l4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8L4 9.8 8.8 8Z"/><path d="m17.8 14.4.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9Z"/></svg>',
  chat: SV + '<path d="M20.6 11.7c0 4-3.85 7.2-8.6 7.2-1.1 0-2.2-.18-3.2-.5L4 20.4l1.45-3.6A6.9 6.9 0 0 1 3.4 11.7c0-4 3.85-7.2 8.6-7.2s8.6 3.2 8.6 7.2Z"/></svg>',
  mic: SV + '<rect x="9" y="2.6" width="6" height="10.4" rx="3"/><path d="M6 11a6 6 0 0 0 12 0"/><path d="M12 17v4M9 21h6"/></svg>',
  heart: SV + '<path d="M12 20.3 4.9 13.2a4.7 4.7 0 0 1 6.6-6.6l.5.5.5-.5a4.7 4.7 0 0 1 6.6 6.6Z"/></svg>',
  trash: SV + '<path d="M4 7h16M9.5 7V4.8h5V7M6.6 7l.9 12.2h9l.9-12.2"/></svg>',
  play: SV + '<path d="m8 5 11 7-11 7Z"/></svg>',
  clock: SV + '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 1.9"/></svg>',
  grid: SV + '<rect x="3.4" y="3.4" width="7" height="7" rx="2"/><rect x="13.6" y="3.4" width="7" height="7" rx="2"/><rect x="3.4" y="13.6" width="7" height="7" rx="2"/><rect x="13.6" y="13.6" width="7" height="7" rx="2"/></svg>',
  chk: SV + '<path d="m4.8 12.6 4.6 4.6L19.4 6.6"/></svg>',
};

export function ago(m) {
  if (m < 60) return t('ui.agoMin', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('ui.agoHour', { n: h });
  const d = Math.round(h / 24);
  if (d === 1) return t('ui.yesterday');
  if (d < 7) return t('ui.agoDay', { n: d });
  return t('ui.agoWeek', { n: Math.round(d / 7) });
}

export function fmtN(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return String(n ?? '');
  const rounded = Math.abs(num - Math.round(num)) < 1e-6 ? Math.round(num) : Math.round(num * 100) / 100;
  return fmtNum(rounded, { maximumFractionDigits: 2 });
}

export function fmtTs(ts) {
  const d = new Date(ts);
  const z = (n) => (n < 10 ? '0' + n : '' + n);
  return (d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
}

let toastT = null;
let toastActionFn = null;
let toastWired = false;
export function hideToast() {
  clearTimeout(toastT);
  toastActionFn = null;
  const boxEl = $('#toast');
  const actEl = $('#toastAct');
  if (boxEl) boxEl.classList.remove('on', 'has-act', 'is-err', 'is-ok');
  if (actEl) actEl.hidden = true;
}
export function toast(msg, opts) {
  const msgEl = $('#toastMsg');
  const boxEl = $('#toast');
  if (!msgEl || !boxEl) return;
  const o = opts && typeof opts === 'object' ? opts : null;
  const actEl = $('#toastAct');
  if (actEl && !toastWired) {
    toastWired = true;
    actEl.addEventListener('click', () => {
      const fn = toastActionFn;
      toastActionFn = null;
      clearTimeout(toastT);
      boxEl.classList.remove('on', 'has-act', 'is-err', 'is-ok');
      actEl.hidden = true;
      if (typeof fn === 'function') fn();
    });
  }
  msgEl.textContent = msg;
  const hasAct = Boolean(actEl && o && o.actionLabel && typeof o.onAction === 'function');
  toastActionFn = hasAct ? o.onAction : null;
  if (actEl) {
    actEl.hidden = !hasAct;
    actEl.textContent = hasAct ? String(o.actionLabel) : '';
  }
  boxEl.classList.toggle('has-act', hasAct);
  boxEl.classList.toggle('is-err', Boolean(o && o.tone === 'err'));
  boxEl.classList.toggle('is-ok', Boolean(o && o.tone === 'ok'));
  boxEl.classList.add('on');
  clearTimeout(toastT);
  const ms = (o && Number(o.duration) > 0) ? Number(o.duration) : (hasAct ? 4800 : 2300);
  toastT = setTimeout(() => {
    toastActionFn = null;
    boxEl.classList.remove('on', 'has-act', 'is-err', 'is-ok');
    if (actEl) actEl.hidden = true;
  }, ms);
}

export function renderPlgPager(total, page) {
  const pg = $('#ptsPager');
  if (!pg) return;
  if (total <= 1) { pg.innerHTML = ''; return; }
  const chevL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>';
  const chevR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m10 6 6 6-6 6"/></svg>';
  let html = '<button class="pg" data-ppg="prev"' + (page === 1 ? ' disabled' : '') + ' aria-label="' + esc(t('ui.prevPage')) + '">' + chevL + '</button>';
  const shown = [];
  for (let n = 1; n <= total; n++) {
    if (total <= 7 || n === 1 || n === total || Math.abs(n - page) <= 1) shown.push(n);
    else if (shown[shown.length - 1] !== 0) shown.push(0);
  }
  shown.forEach((n) => {
    html += n === 0
      ? '<span class="pgd">…</span>'
      : '<button class="pg ' + (n === page ? 'on' : '') + '" data-ppg="' + n + '">' + n + '</button>';
  });
  html += '<button class="pg" data-ppg="next"' + (page === total ? ' disabled' : '') + ' aria-label="' + esc(t('ui.nextPage')) + '">' + chevR + '</button>';
  pg.innerHTML = html;
}

const VISIBLE_PRICE_METRICS = [
  'interview_minute',
  'resume_optimize',
  'resume_parse',
];

function ruleNoteFor(metric, fallback) {
  if (metric === 'interview_minute') return t('pts.ruleNote.interview_minute');
  if (metric === 'resume_optimize') return t('pts.ruleNote.resume_optimize');
  if (metric === 'resume_parse') return t('pts.ruleNote.resume_parse');
  return fallback || t('pts.ruleNote.default');
}

function ruleUnitFor(metric, rawUnit) {
  if (metric === 'interview_minute') return t('pts.unit.minute');
  if (metric === 'resume_optimize') return t('pts.unit.run');
  if (metric === 'resume_parse') return t('pts.unit.resume');
  return String(rawUnit || t('pts.unit.run')).trim() || t('pts.unit.run');
}

function ruleNameFor(metric, fallback) {
  const key = 'pts.metric.' + metric;
  const val = t(key, null, '');
  return val && val !== key ? val : (fallback || metric);
}

function fallbackPriceRules() {
  return [
    { metric: 'interview_minute', creditCost: 10 },
    { metric: 'resume_optimize', creditCost: 15 },
    { metric: 'resume_parse', creditCost: 20 },
  ];
}

export function renderPointsRules() {
  const body = $('#ptsRulesBody');
  if (!body) return;
  const raw = Array.isArray(state.ptsPrices) && state.ptsPrices.length
    ? state.ptsPrices
    : fallbackPriceRules();
  const visibleSet = new Set(VISIBLE_PRICE_METRICS);
  const orderOf = (m) => VISIBLE_PRICE_METRICS.indexOf(String(m || ''));
  const rows = raw
    .filter((item) => item && visibleSet.has(String(item.metric || '')) && Number(item.creditCost ?? item.credit_cost) > 0)
    .slice()
    .sort((a, b) => orderOf(a.metric) - orderOf(b.metric));
  const list = rows.length ? rows : fallbackPriceRules();
  body.innerHTML = list.map((rule) => {
    const cost = Number(rule.creditCost ?? rule.credit_cost) || 0;
    const unit = ruleUnitFor(rule.metric, rule.unit_name);
    const displayName = ruleNameFor(rule.metric, rule.display_name);
    const note = ruleNoteFor(rule.metric, rule.notes);
    return '<tr>'
      + '<td class="prules-name"><b>' + esc(displayName) + '</b></td>'
      + '<td class="prules-cost"><b>' + fmtN(cost) + '</b><span>' + esc(t('pts.unitPer', { unit })) + '</span></td>'
      + '<td class="prules-desc">' + esc(note) + '</td>'
      + '</tr>';
  }).join('');
}

const EXACT_LEDGER_REASON_KEYS = new Map([
  ['积分账户取整补齐', 'pts.reason.rounding'],
  ['旧版积分小数余额向上取整补足', 'pts.reason.rounding'],
  ['積分帳戶取整補足', 'pts.reason.rounding'],
  ['Credit balance rounding adjustment', 'pts.reason.rounding'],
  ['预扣积分', 'pts.reason.credit_hold'],
  ['預扣積分', 'pts.reason.credit_hold'],
  ['Credit hold', 'pts.reason.credit_hold'],
  ['AI 调用失败退回积分', 'pts.reason.ai_fail_refund'],
  ['AI 呼叫失敗退回積分', 'pts.reason.ai_fail_refund'],
  ['Refunded due to AI request failure', 'pts.reason.ai_fail_refund'],
  ['过期预扣自动退回积分', 'pts.reason.expired_hold_refund'],
  ['历史过期预扣自动退回积分', 'pts.reason.expired_hold_refund'],
  ['逾期預扣自動退回積分', 'pts.reason.expired_hold_refund'],
  ['Auto-refunded expired credit hold', 'pts.reason.expired_hold_refund'],
  ['按实际语音时长结算', 'pts.reason.audio_settled'],
  ['依實際語音時長結算', 'pts.reason.audio_settled'],
  ['Settled by actual audio duration', 'pts.reason.audio_settled'],
  ['语音调用未产生有效用量，已退回', 'pts.reason.audio_no_usage'],
  ['語音呼叫未產生有效用量，已退回', 'pts.reason.audio_no_usage'],
  ['No billable audio usage; credits refunded', 'pts.reason.audio_no_usage'],
  ['语音识别失败，已退回预留积分', 'pts.reason.asr_fail_refund'],
  ['語音辨識失敗，已退回預留積分', 'pts.reason.asr_fail_refund'],
  ['Speech recognition failed; held credits refunded', 'pts.reason.asr_fail_refund'],
  ['语音合成失败，已退回预留积分', 'pts.reason.tts_fail_refund'],
  ['語音合成失敗，已退回預留積分', 'pts.reason.tts_fail_refund'],
  ['Speech synthesis failed; held credits refunded', 'pts.reason.tts_fail_refund'],
  ['TTS 连接已关闭', 'pts.reason.tts_closed'],
  ['語音合成連線已關閉', 'pts.reason.tts_closed'],
  ['Speech synthesis connection closed', 'pts.reason.tts_closed'],
  ['支付退款扣回积分', 'pts.reason.pay_refund_deduct'],
  ['支付退款扣回積分', 'pts.reason.pay_refund_deduct'],
  ['Credits deducted for payment refund', 'pts.reason.pay_refund_deduct'],
  ['支付退款失败，积分已恢复', 'pts.reason.pay_refund_restore'],
  ['支付退款失敗，積分已恢復', 'pts.reason.pay_refund_restore'],
  ['Payment refund failed; credits restored', 'pts.reason.pay_refund_restore'],
  ['支付渠道退款回调', 'pts.reason.pay_refund_callback'],
  ['支付管道退款回呼', 'pts.reason.pay_refund_callback'],
  ['Payment provider refund callback', 'pts.reason.pay_refund_callback'],
  ['支付渠道退款失败', 'pts.reason.pay_refund_failed'],
  ['支付管道退款失敗', 'pts.reason.pay_refund_failed'],
  ['Payment provider refund failed', 'pts.reason.pay_refund_failed'],
  ['运营活动赠送积分', 'pts.reason.grant_campaign'],
  ['營運活動贈送積分', 'pts.reason.grant_campaign'],
  ['Campaign bonus credits', 'pts.reason.grant_campaign'],
  ['内测体验官专属积分', 'pts.reason.grant_beta'],
  ['內測體驗官專屬積分', 'pts.reason.grant_beta'],
  ['Beta tester exclusive credits', 'pts.reason.grant_beta'],
  ['邀请好友奖励积分', 'pts.reason.grant_referral'],
  ['邀請好友獎勵積分', 'pts.reason.grant_referral'],
  ['Referral reward credits', 'pts.reason.grant_referral'],
  ['校园/合作机构专属赠分', 'pts.reason.grant_vip'],
  ['校園／合作機構專屬贈分', 'pts.reason.grant_vip'],
  ['Campus & partner exclusive credits', 'pts.reason.grant_vip'],
  ['服务体验补偿积分', 'pts.reason.grant_compensation'],
  ['服務體驗補償積分', 'pts.reason.grant_compensation'],
  ['Service compensation credits', 'pts.reason.grant_compensation'],
  ['异常消费积分退回', 'pts.reason.grant_consume_refund'],
  ['異常消費積分退回', 'pts.reason.grant_consume_refund'],
  ['Refund for abnormal credit deduction', 'pts.reason.grant_consume_refund'],
  ['官方客服发放积分', 'pts.reason.grant_manual'],
  ['官方客服發放積分', 'pts.reason.grant_manual'],
  ['Official support credit grant', 'pts.reason.grant_manual'],
  ['管理员人工调账', 'pts.reason.grant_adjust'],
  ['管理員人工調帳', 'pts.reason.grant_adjust'],
  ['Manual account adjustment', 'pts.reason.grant_adjust'],
  ['ATS 简历优化', 'pts.reason.ats_optimize'],
  ['ATS 履歷優化', 'pts.reason.ats_optimize'],
  ['ATS Resume Optimization', 'pts.reason.ats_optimize'],
  ['ATS 简历评分对比', 'pts.reason.ats_score'],
  ['ATS 履歷評分對比', 'pts.reason.ats_score'],
  ['ATS Resume Score Comparison', 'pts.reason.ats_score'],
  ['简历翻译（英文）', 'pts.reason.translate_en'],
  ['履歷翻譯（英文）', 'pts.reason.translate_en'],
  ['Resume translation (English)', 'pts.reason.translate_en'],
  ['简历翻译（中文）', 'pts.reason.translate_zh'],
  ['履歷翻譯（中文）', 'pts.reason.translate_zh'],
  ['Resume translation (Chinese)', 'pts.reason.translate_zh'],
  ['网申智能预填', 'pts.reason.prefill'],
  ['網申智慧預填', 'pts.reason.prefill'],
  ['Smart application autofill', 'pts.reason.prefill'],
  ['Networking 人脉建议', 'pts.reason.networking'],
  ['Networking 人脈建議', 'pts.reason.networking'],
  ['Networking recommendations', 'pts.reason.networking'],
  ['求职档案 AI 生成', 'pts.reason.app_profile'],
  ['求職檔案 AI 產生', 'pts.reason.app_profile'],
  ['AI application profile generation', 'pts.reason.app_profile'],
  ['未提交有效回答，免扣积分', 'pts.reason.no_answer_free'],
  ['未提交有效回答，免扣積分', 'pts.reason.no_answer_free'],
  ['No valid answer submitted; no credits charged', 'pts.reason.no_answer_free'],
]);

function localizeLedgerReason(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const exactKey = EXACT_LEDGER_REASON_KEYS.get(s);
  if (exactKey) return t(exactKey);

  let m = s.match(/^(?:语音合成|語音合成)\s*([\d.]+)\s*秒[，,]\s*(?:按|依)(?:实际|實際)(?:时|時)(?:长|長)(?:结算|結算)$/)
    || s.match(/^Speech synthesis\s*·\s*([\d.]+)s\s*\(settled by actual duration\)$/i);
  if (m) return t('pts.reason.tts_settled', { sec: m[1] });

  m = s.match(/^(?:语音识别|語音辨識)\s*([\d.]+)\s*秒[，,]\s*(?:按|依)(?:实际|實際)(?:时|時)(?:长|長)(?:结算|結算)$/)
    || s.match(/^Speech recognition\s*·\s*([\d.]+)s\s*\(settled by actual duration\)$/i);
  if (m) return t('pts.reason.asr_settled', { sec: m[1] });

  m = s.match(/^(?:新用户注册赠送|新用戶註冊贈送)\s*([\d.]+)\s*(?:积分|積分)$/)
    || s.match(/^Welcome bonus:\s*([\d.]+)\s*credits$/i);
  if (m) return t('pts.reason.signup_welcome_amount', { amount: m[1] });

  m = s.match(/^(?:AI\s*模拟面试|AI\s*模擬面試|AI\s*Mock\s*Interview)\s*[·•]\s*(.+?)\s*[（(]\s*(\d+)\s*(?:分钟|分鐘|min)\s*[）)]$/i);
  if (m) return t('pts.reason.interview_company', { company: m[1].trim(), mins: m[2] });

  m = s.match(/^(?:AI\s*模拟面试|AI\s*模擬面試|AI\s*Mock\s*Interview)\s*[（(]\s*(\d+)\s*(?:分钟|分鐘|min)\s*[）)]$/i);
  if (m) return t('pts.reason.interview_simple', { mins: m[1] });

  m = s.match(/^(?:ATS\s*简历优化|ATS\s*履歷優化|ATS\s*Resume\s*Optimization)\s*[·•]\s*(.+)$/i);
  if (m) return t('pts.reason.ats_optimize_target', { target: m[1].trim() });

  m = s.match(/^(?:简历解析与画像|履歷解析與畫像|Resume\s*Parsing\s*&\s*Profile|Resume\s*Parse\s*&\s*Profile)\s*[·•]\s*(.+)$/i);
  if (m) return t('pts.reason.resume_parse_file', { file: m[1].trim() });

  m = s.match(/^(?:重新解析简历|重新解析履歷|Re-parse\s*resume)\s*[·•]\s*(.+)$/i);
  if (m) return t('pts.reason.resume_reparse_file', { file: m[1].trim() });

  return s;
}

export function renderPoints() {
  const balEl = $('#ptsBal');
  if (!balEl) return;
  renderPointsRules();
  const PTS = state.pts;
  const PLOG = state.plog;
  balEl.textContent = PTS === null ? '—' : fmtN(PTS);
  const list = $('#ptsLog'), empty = $('#ptsEmpty'), foot = $('#ptsFoot');
  if (!PLOG.length) {
    if (list) list.innerHTML = '';
    if (empty) empty.hidden = false;
    if (foot) foot.hidden = true;
    const hintEmpty = $('#ptsHint');
    if (hintEmpty) {
      hintEmpty.innerHTML = PTS === null
        ? t('pts.loadFailHint')
        : t('pts.emptyHint');
    }
    return;
  }
  if (empty) empty.hidden = true;
  if (foot) foot.hidden = false;
  const summary = state.ptsSummary;
  let spendN = 0, spendSum = 0;
  if (summary && Number.isFinite(summary.totalSpendCount)) {
    spendN = summary.totalSpendCount;
    spendSum = summary.totalSpentCredits;
  } else {
    PLOG.forEach((x) => { if (x.cost > 0) { spendN++; spendSum += x.cost; } });
  }
  const frozenBal = summary && summary.frozenBalance > 0 ? summary.frozenBalance : 0;
  const hintEl = $('#ptsHint');
  if (hintEl) {
    const baseText = spendN
      ? t('pts.spentSummary', { count: spendN, sum: fmtN(spendSum) })
      : t('pts.noRecordsHint');
    hintEl.innerHTML = frozenBal > 0
      ? baseText + t('pts.frozenSuffix', { frozen: fmtN(frozenBal) })
      : baseText;
  }
  const totalP = Math.max(1, Math.ceil(PLOG.length / PPL));
  if (state.pLogPage > totalP) state.pLogPage = totalP;
  if (state.pLogPage < 1) state.pLogPage = 1;
  const from0 = (state.pLogPage - 1) * PPL;
  const pageRows = PLOG.slice(from0, from0 + PPL);
  const cntEl = $('#ptsCount');
  if (cntEl) cntEl.innerHTML = t('pts.pageRange', { from: from0 + 1, to: from0 + pageRows.length, total: PLOG.length });
  if (list) {
    list.innerHTML = pageRows.map((x) => {
      const allowedKinds = new Set(['ats', 'mock', 'signup', 'promo', 'refund', 'purchase', 'grant', 'adjust', 'other']);
      const cls = allowedKinds.has(x.kind) ? x.kind : (x.kind === 'gift' ? 'signup' : 'other');
      const lbl = x.labelKey ? t(x.labelKey) : (x.label || (x.kind === 'ats' ? t('nav.ats') : x.kind === 'mock' ? t('nav.mock') : t('pts.metric.change')));
      const ico = cls === 'ats'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6"/></svg>'
        : cls === 'mock'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>'
          : '';
      const cost = x.cost < 0 ? '+' + fmtN(Math.abs(x.cost)) : '−' + fmtN(x.cost);
      const who = x.jobKey ? t(x.jobKey) : (localizeLedgerReason(x.rawReason || x.job) || lbl);
      return '<div class="pitem">'
        + '<span class="pk ' + cls + '" title="' + esc(lbl) + '">' + ico + '<span class="pk-t">' + esc(lbl) + '</span></span>'
        + '<div class="pwho"><b>' + esc(who) + '</b>' + (x.c ? '<span>' + esc(x.c) + '</span>' : '') + '</div>'
        + '<span class="pcost ' + (x.cost < 0 ? 'plus' : '') + '">' + cost + '</span>'
        + '<div class="pmt">' + fmtTs(x.ts) + '<b>' + esc(t('pts.balAfter', { bal: fmtN(x.bal) })) + '</b></div>'
        + '</div>';
    }).join('');
  }
  renderPlgPager(totalP, state.pLogPage);
}

export function syncSearchUI() {
  const qi = $('#q');
  const box = qi ? qi.closest('.search-main') : null;
  const clr = $('#qClear');
  const val = qi ? String(qi.value || '') : '';
  if (clr) clr.hidden = !val;
  if (box) box.classList.toggle('has-val', Boolean(val));
}

export function go(v) {
  if (v === 'set') v = 'me';
  if (!$('#v-' + v)) v = 'jobs';
  if (typeof hooks.guardView === 'function' && hooks.guardView(v) === false) {
    try {
      const safeView = $('#v-' + state.view) ? state.view : 'jobs';
      history.replaceState(null, '', safeView === 'jobs' ? hooks.jobsHash() : '#' + safeView);
    } catch (e) {}
    return false;
  }
  const prevView = state.view;
  if (prevView && prevView !== v) {
    viewScroll[prevView] = window.scrollY || document.documentElement.scrollTop || 0;
  }
  if (prevView === 'mock' && v !== 'mock' && typeof hooks.cleanupMock === 'function') hooks.cleanupMock();
  state.view = v;
  $$('.view').forEach((s) => { s.classList.toggle('on', s.id === 'v-' + v); });
  const navActive = v === 'company' ? 'jobs' : v;
  $$('#snav .nv').forEach((a) => { a.classList.toggle('on', a.dataset.go === navActive); });
  syncMobileNav(v, state.S && state.S.tab);
  closeMobileNav(false);
  const su = $('.suser');
  if (su) su.classList.toggle('on', v === 'me');
  if (v === 'diag') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    hooks.renderAtsWorkspace();
  }
  if (v === 'ats' || v === 'mock') hooks.renderQueue(v);
  if (v === 'ats') hooks.renderAtsWorkspace();
  if (v === 'mock') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    if (typeof hooks.renderMockSetup === 'function') hooks.renderMockSetup();
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
  }
  if (v === 'pts') {
    renderPoints();
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
  }
  if (v === 'me') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    if (typeof hooks.ensureMockHistory === 'function') hooks.ensureMockHistory();
    if (typeof hooks.paintMe === 'function') hooks.paintMe();
  }
  if (v === 'resume') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    hooks.renderRes();
  }
  if (v !== 'company') {
    try { localStorage.setItem(LAST_VIEW_KEY, v); } catch (e) {}
    try { history.replaceState(null, '', v === 'jobs' ? hooks.jobsHash() : '#' + v); } catch (e) {}
  }
  if (prevView !== v) window.scrollTo(0, viewScroll[v] || 0);
  return true;
}

export function applyMini(on) {
  const collapsed = Boolean(on);
  document.documentElement.classList.toggle('side-mini', collapsed);
  document.body.classList.toggle('side-mini', collapsed);
  document.body.classList.remove('mini');
  const b = $('#sideToggle');
  if (!b) return;
  b.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  const label = collapsed ? t('nav.expandSide') : t('nav.collapseSide');
  b.setAttribute('aria-label', label);
  b.setAttribute('title', label);
}

export function initSidebar() {
  const toggle = $('#sideToggle');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const on = !document.documentElement.classList.contains('side-mini');
      applyMini(on);
      lsSet(K_MINI, on);
    });
  }
  applyMini(lsGet(K_MINI, false));
  requestAnimationFrame(() => {
    document.documentElement.classList.remove('no-side-anim');
  });
}

export function initSet() {
  /* 只有真实生效的开关才保留状态；未接上的能力在 HTML 里标 data-soon 并禁用。 */
  const cfg = lsGet(K_SET, null) || {};
  $$('[data-set]').forEach((sw) => {
    const soon = sw.hasAttribute('data-soon');
    const on = !soon && cfg[sw.dataset.set] === true;
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function companyMonogram(name) {
  const raw = String(name || '').trim();
  if (!raw) return '?';
  const cleaned = raw
    .replace(/\s*\([^)]{1,48}\)\s*$/g, '')
    .replace(/\s*(?:\||–|—|-)\s+.+$/g, '')
    .trim() || raw;
  const stop = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'in', 'on', 'at', 'inc', 'llc', 'ltd', 'corp', 'co', 'company', 'group', 'holdings']);
  const tokens = cleaned.split(/[\s/&,+·]+/).filter(Boolean);
  const meaningful = tokens.filter((w) => !stop.has(w.toLowerCase()));
  const words = meaningful.length ? meaningful : tokens;
  if (words.length >= 2) {
    const a = words[0].replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').charAt(0);
    const b = words[1].replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').charAt(0);
    if (a && b) return (a + b).toUpperCase();
  }
  const single = (words[0] || cleaned).replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '');
  if (!single) return cleaned.charAt(0).toUpperCase() || '?';
  if (/^[\u4e00-\u9fff]/.test(single)) return single.slice(0, 1);
  return single.slice(0, 2).toUpperCase();
}

export function companyTone(name) {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return 0;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 8;
}

const SUPABASE_LOGO_PREFIX = 'https://supabase.liorvix.com/storage/v1/object/public/risingpath-assets/company-logos/';

export function sameOriginLogoUrl(url) {
  const s = String(url || '').trim();
  if (!s.startsWith(SUPABASE_LOGO_PREFIX)) return s;
  const host = typeof location !== 'undefined' ? location.hostname : '';
  if (host !== 'liorvix.com' && host !== 'www.liorvix.com') return s;
  return '/media/logos/' + s.slice(SUPABASE_LOGO_PREFIX.length);
}

export function tileLogoHTML(j) {
  const co = String((j && (j.c || j.company)) || '').trim();
  let src = String((j && (j.logo || j.logo_url)) || '').trim();
  let fb = String((j && (j.logoFallback || j.logo_fallback_url)) || '').trim();
  if (!src && !fb && co) {
    const cached = lookupCompanyLogo(co);
    src = cached.src;
    fb = cached.fb;
  }
  if (!src && fb) {
    src = fb;
    fb = '';
  }
  const rawSrc = src;
  src = sameOriginLogoUrl(src);
  if (src !== rawSrc && !fb) fb = rawSrc;
  const mono = companyMonogram(co || (j && j.i) || '?');
  const tone = companyTone(co || (j && j.i) || '');
  return '<div class="tile' + (src ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</div>';
}

export function wireTileLogos(root) {
  if (!root || !root.querySelectorAll) return;
  Array.prototype.forEach.call(root.querySelectorAll('.tile img.timg'), (img) => {
    if (img.dataset.logoWired === '1') return;
    img.dataset.logoWired = '1';
    const tile = img.parentNode;
    const show = () => { img.classList.add('ok'); if (tile) tile.classList.add('ok'); };
    const fail = () => {
      const fb = img.getAttribute('data-fb');
      if (fb && img.src !== fb) { img.setAttribute('data-fb', ''); img.src = fb; return; }
      img.remove();
      if (tile) tile.classList.remove('has-img', 'ok');
    };
    if (img.complete) {
      if (img.naturalWidth) show(); else fail();
      return;
    }
    img.addEventListener('load', show);
    img.addEventListener('error', fail);
  });
}

export function syncThemeSeg(mode) {
  const cur = mode || document.documentElement.getAttribute('data-theme') || 'light';
  $$('[data-theme-choice]').forEach((btn) => {
    const isOn = btn.getAttribute('data-theme-choice') === cur;
    btn.classList.toggle('on', isOn);
    btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
  });
}

export function syncThemeControls(mode) {
  const cur = mode || (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  const txt = cur === 'dark' ? t('nav.themeToLight') : t('nav.themeToDark');
  $$('#themeBtn, [data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-label', txt);
    btn.title = txt;
  });
  syncThemeSeg(cur);
}

export function setTheme(mode) {
  const next = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  syncThemeControls(next);
  try { localStorage.setItem('lrx_theme', next); } catch (e) {}
}

export function initTheme() {
  const root = document.documentElement;
  const btn = document.getElementById('themeBtn');
  if (btn) {
    btn.addEventListener('click', () => {
      setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  }
  syncThemeControls();
}
