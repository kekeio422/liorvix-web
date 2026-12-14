// AI Match modular helpers: error mapping, restored-run banner, batch re-eval bar, and feedback controls.
import { esc } from './ui.js';

export const MATCH_FEEDBACK_OPTIONS = [
  { v: 'interested', t: '感兴趣' },
  { v: 'not_interested', t: '不感兴趣' },
  { v: 'inaccurate', t: '匹配不准' },
];

export function matchErrorInfo(error) {
  const status = error && error.status;
  const code = error && error.code;
  const message = (error && (error.serverMessage || error.message)) || '';
  if (code === 'CREDIT_INSUFFICIENT' || status === 402) {
    return { kind: 'credits', title: '积分不足', message: '这次 AI 选岗需要扣积分，当前账户余额不够。' };
  }
  if (status === 401) return { kind: 'auth', title: '登录已过期', message: '请重新登录后再发起 AI 选岗。' };
  if (status === 409) return { kind: 'profile', title: '简历画像还没确认', message: '服务端只给已确认画像的简历打分，先去简历页确认。' };
  if (status === 429) {
    return { kind: 'throttle', title: '匹配请求太频繁', message: '短时间内请求过多，稍等一下再试。', retryAfter: Number(error && error.retryAfter) || 30 };
  }
  if (status === 504) return { kind: 'timeout', title: '这次匹配超时了', message: '已经出来的结果会保留，可以缩小范围或直接重试。' };
  if (status === 400) return { kind: 'bad', title: '请求参数不对', message: message || '检查一下筛选条件再试。' };
  if (status === 502 || status === 503) return { kind: 'upstream', title: '匹配服务暂时不可用', message: '上游还没准备好，稍后重试。' };
  return { kind: 'network', title: '匹配没跑起来', message: message || '网络或服务端出了点问题，可以重试。' };
}

export function matchRestoredBannerHTML(MATCH) {
  if (!MATCH || !MATCH.restored || !MATCH.matches.length) return '';
  const summary = MATCH.meta && MATCH.meta.match_summary;
  const count = MATCH.matches.length;
  const timeText = summary && summary.created_at
    ? new Date(summary.created_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '24 小时内';
  return '<div class="mrestored" id="matchRestoredBar">'
    + '<div class="mrst-copy">'
    + '<strong>已自动恢复最近一次匹配结果（未重复消耗积分）</strong>'
    + '<span>时间：' + esc(timeText) + ' · 共 ' + count + ' 个精选岗位</span>'
    + '</div>'
    + '<button class="btn-ghost" type="button" data-mretry>重新全库匹配</button>'
    + '</div>';
}

export function matchBatchBarHTML(MATCH) {
  const n = MATCH && MATCH.selectedIds ? MATCH.selectedIds.size : 0;
  if (!n) return '';
  const ready = n >= 2 && n <= 8;
  const hint = n < 2 ? '再勾选 1 个岗位即可发起批量重评（支持 2–8 个）'
    : '已勾选 ' + n + ' 个岗位，可针对这些岗位重跑精细评估';
  return '<div class="mbatchbar" id="matchBatchBar">'
    + '<span class="mbb-txt">' + esc(hint) + '</span>'
    + '<div class="mbb-acts">'
    + '<button class="btn-ghost" type="button" data-mbatch-clear>清空选择</button>'
    + '<button class="btn-lime" type="button" data-mbatch-run' + (ready && !MATCH.running ? '' : ' disabled') + '>'
    + (MATCH.running ? '重评中…' : '定向重评已选 (' + n + ')') + '</button>'
    + '</div>'
    + '</div>';
}

export function matchFeedbackHTML(jobId, activeValue) {
  const btns = MATCH_FEEDBACK_OPTIONS.map((opt) => {
    const on = activeValue === opt.v;
    return '<button type="button" class="mfb-btn' + (on ? ' on' : '') + '" data-mfb="' + opt.v + '"'
      + ' data-mfb-id="' + esc(jobId) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
      + esc(opt.t) + '</button>';
  }).join('');
  return '<div class="mfb-bar"><span class="mfb-lbl">反馈纠偏</span><div class="mfb-btns">' + btns + '</div></div>';
}

export function matchSponsorText(v) {
  return v === 'yes' ? '明确支持' : v === 'no' ? '不支持' : '未注明';
}

export function matchDeadlineText(raw) {
  const ts = Date.parse(raw || '');
  if (!Number.isFinite(ts)) return { text: '未标注', cls: '' };
  const d = new Date(ts);
  const days = Math.ceil((ts - Date.now()) / 86400000);
  if (days < 0) return { text: '已过期', cls: 'bad' };
  const label = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  if (days <= 7) return { text: label + ' · 剩 ' + days + ' 天', cls: 'warn' };
  return { text: label, cls: '' };
}

export function matchErrorHTML(err) {
  const actions = [];
  if (err.kind === 'credits') actions.push('<button class="btn-ghost" type="button" data-go="pts">去积分</button>');
  if (err.kind === 'profile') actions.push('<button class="btn-ghost" type="button" data-go="resume">去简历页</button>');
  if (err.kind !== 'profile' && err.kind !== 'auth') actions.push('<button class="btn-ghost" type="button" data-mretry>重试</button>');
  let extra = '';
  if (err.kind === 'credits') {
    const bal = window.LXR && window.LXR.credits ? Number(window.LXR.credits.balance) : NaN;
    if (Number.isFinite(bal)) extra = ' 当前余额 ' + bal + ' 积分。';
  }
  return '<div class="mnotice bad" role="alert"><b>' + esc(err.title) + '</b>'
    + '<span>' + esc(err.message) + esc(extra) + '</span>'
    + (actions.length ? '<div class="mact">' + actions.join('') + '</div>' : '')
    + '</div>';
}
