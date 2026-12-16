/* ATS runner 视图（纯拼装，不碰状态，≤400 行）：
   完整简历左右双栏对照（教育/项目/工作/技能全板块还原 + 高亮标注）、
   逐条/模块采纳、引擎溯源校验、同口径评分对比、总结条与导出。 */
import { esc, jobMetaLine } from './ui.js';
import { cvLineLeft, cvLineRight, scoreComparisonHTML } from './ats-export.js';
import {
  scoreState, flaggedList, diagSide, numOrNull,
  tabOf, tabsHTML, reportTabHTML, keywordsTabHTML, historyTabHTML,
} from './ats-compare-tabs.js';

const SECTION_HEAD = {
  education: '教育背景 / Education',
  projects: '项目经历 / Project Experience',
  experience: '工作经历 / Work Experience',
  skills: '技能清单 / Technical Skills',
  summary: '个人简介 / Summary',
  certifications: '证书资质 / Certifications',
  contact: '联系方式 / Contact',
};

/* 按标准英文/中文简历阅读顺序排列板块，让左右对照一眼像两份完整简历。 */
const SECTION_ORDER = ['education', 'projects', 'experience', 'skills', 'summary', 'certifications', 'contact'];

const TREND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 16 5-5 4 3 7-8"/><path d="M16 6h5v5"/></svg>';
const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 11 12 15.5 16.5 11M5 20h14"/></svg>';
const BACK_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m13 5-7 7 7 7"/></svg>';
const REGEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.6 15.4A7.5 7.5 0 0 0 19.4 17"/><path d="M18.4 8.6A7.5 7.5 0 0 0 4.6 7"/></svg>';

export function optAccepted(st) {
  let n = 0;
  ((st && st.changes) || []).forEach((c) => { if (st.acc[c.id]) n++; });
  return n;
}
function gradeClass(grade) { return grade === 'pass' ? 'ok' : grade === 'fail' ? 'bad' : grade === 'risk' ? 'warn' : 'neutral'; }
function scorePill(score, grade, label) {
  return score == null ? '' : '<span class="atsx-pill ' + gradeClass(grade) + '"><i aria-hidden="true"></i>' + score + ' 分' + (label ? '（' + esc(label) + '）' : '') + '</span>';
}
function statusOf(st) {
  if (st && st.j && /^历史版本/.test(String(st.j.level || ''))) return { text: '历史版本', done: true };
  return (st && st.saved) ? { text: '已保存', done: true } : { text: '待确认', done: false };
}
function resumeNameOf(st) {
  const fromDiag = st && st.diagnosis && st.diagnosis.before && st.diagnosis.before.resume;
  if (fromDiag && (fromDiag.fileName || fromDiag.name)) return String(fromDiag.fileName || fromDiag.name);
  if (st && st.resumeName) return String(st.resumeName);
  const items = (typeof window !== 'undefined' && window.LXR && window.LXR.resumeItems) || [];
  const hit = st && st.resumeId ? items.find((it) => String(it.realId) === String(st.resumeId)) : null;
  return hit ? String(hit.name || hit.fileName || '') : '';
}
function targetLabel(st) {
  const j = (st && st.j) || {};
  const company = String(j.c || '').trim();
  const title = String(j.title || '').trim();
  return (!company && !title) ? '' : (company ? company + ' — ' : '') + (title || '未命名岗位');
}

function scoreChipHTML(sc) {
  if (sc.before == null && sc.after == null) return '';
  if (sc.before != null && sc.after != null) {
    const diff = sc.after - sc.before;
    const diffText = diff === 0 ? '持平' : (diff > 0 ? '+' : '') + diff + ' 分';
    const source = sc.afterSource === 'comparison' ? '当前采纳版的同口径引擎重评分' : '全部采纳后的引擎实算得分';
    return '<span class="cmpafter atsx-scorechip ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '" title="' + esc(source) + '">'
      + TREND_ICON + 'ATS 得分' + (diff > 0 ? '提升' : '变化') + '：<b>' + sc.before + '</b> → <b>' + sc.after + '</b>'
      + '<em>(' + esc(diffText) + ')</em></span>';
  }
  return '<span class="cmpafter atsx-scorechip">' + TREND_ICON + 'ATS 得分：<b>'
    + (sc.after != null ? sc.after : sc.before) + '</b></span>';
}

function compareHeadHTML(st) {
  const sc = scoreState(st);
  const resume = resumeNameOf(st);
  const target = targetLabel(st);
  const status = statusOf(st);
  const canExport = Boolean(st.resumeData);
  return '<header class="atsx-head">'
    + '<div class="atsx-headmain">'
    + '<div class="atsx-crumbrow">'
    + '<button class="atsx-back" type="button" data-back="ats">' + BACK_ICON + '返回诊断台</button>'
    + '<span class="atsx-crumb">工作空间 <i>/</i> ATS 优化 <i>/</i> 左右对比修改</span>'
    + '<span class="pil ' + (status.done ? 'done' : 'run') + '"><i></i>' + esc(status.text) + '</span>'
    + '</div>'
    + '<h2>ATS 简历优化 · 左右对比修改</h2>'
    + '<p class="atsx-sub">智能润色前后对比 · 核心关键词补齐、经历量化重构与文本差异对比（Diff View）</p>'
    + '</div>'
    + '<div class="atsx-actions">'
    + scoreChipHTML(sc)
    + '<button class="btn-ghost atsx-regen" type="button" data-atsd-go title="按当前目标重新优化，会消耗积分">'
    + REGEN_ICON + '重新生成</button>'
    + (canExport
      ? '<button class="btn-ghost atsx-exp" type="button" data-ats-export="pdf">' + DOWNLOAD_ICON + '导出 PDF</button>'
        + '<button class="btn-lime atsx-exp" type="button" data-ats-export="docx">' + DOWNLOAD_ICON + '导出优化后简历 (.docx)</button>'
      : '')
    + '</div></header>'
    + tabsHTML(st)
    + ((target || resume)
      ? '<div class="atsx-meta">'
        + (target ? '<span class="atsx-chip"><i>目标岗位</i>' + esc(target) + '</span>' : '')
        + (resume ? '<span class="atsx-chip"><i>简历</i>' + esc(resume) + '</span>' : '')
        + '</div>'
      : '');
}

function colHeadHTML(st, side) {
  const sc = scoreState(st);
  const isLeft = side === 'before';
  const score = isLeft ? sc.before : sc.after;
  const note = !isLeft && score != null && sc.afterSource === 'diagnosis' ? '（全量采纳）' : '';
  return '<div class="atsx-colhead"><span class="atsx-colname">'
    + (isLeft ? '优化前 · 原简历内容' : 'AI 优化后 · 智能润色版本') + '</span>'
    + (score != null
      ? '<em class="atsx-colscore">（ATS 得分：<b>' + score + '</b> / 100' + note + '）</em>'
      : '')
    + '</div>';
}

function paperHeadHTML(st, side) {
  const sc = scoreState(st);
  const isLeft = side === 'before';
  const score = isLeft ? sc.before : sc.after;
  const grade = isLeft ? sc.beforeGrade : sc.afterGrade;
  const label = isLeft ? sc.beforeLabel : sc.afterLabel;
  const diff = sc.before != null && sc.after != null ? sc.after - sc.before : null;
  return '<div class="ph atsx-ph ' + side + '">'
    + '<span class="atsx-phaside"><i aria-hidden="true"></i>' + (isLeft ? '优化前' : '优化后') + '</span>'
    + '<span class="atsx-phmeta">' + scorePill(score, grade, label)
    + (!isLeft && diff != null && diff > 0 ? '<span class="atsx-delta">✓ 提升 +' + diff + ' 分</span>' : '')
    + '</span></div>';
}

function beforeFootHTML(st, n) {
  const sc = scoreState(st);
  const note = sc.beforeVerdict || (n ? '共 ' + n + ' 处改写，右栏可逐条或按板块采纳 / 跳过。' : '');
  if (!note) return '';
  return '<div class="atsx-cardfoot before"><b>' + (sc.beforeVerdict ? '诊断痛点' : '改动提示') + '</b><span>'
    + esc(note) + '</span></div>';
}

function adoptHTML(st, acc, n) {
  const sc = scoreState(st);
  const scoreHint = sc.after != null ? '（当前参考分 ' + sc.after + '/100）' : '';
  if (st.saved) {
    return '<div class="savedbar atsx-adoptbar"><b>✓ 已保存这次优化</b>'
      + '<span>服务端已记录采纳结果（' + acc + '/' + n + ' 处）' + scoreHint + '</span>'
      + '<div class="cmpbtns"><button class="btn-ghost" type="button" data-back="ats">返回诊断台</button>'
      + '<button class="btn-lime" type="button" data-cvsave>保存更新</button></div></div>';
  }
  return '<div class="cmpacts atsx-adoptbar"><div class="cmpnote">勾「跳过」的改动会还原成原文；确认后保存，服务端会按当前采纳版重算同口径得分。</div>'
    + '<div class="cmpbtns"><button class="btn-ghost" type="button" data-cvdiscard>放弃，保留原简历</button>'
    + '<button class="btn-lime" type="button" data-cvsave>✓ 采纳此版本 · 保存优化</button></div></div>';
}

function summaryHTML(st, acc, n) {
  const keywords = new Set();
  let quantCount = 0;
  (st.changes || []).forEach((c) => {
    if (!st.acc[c.id]) return;
    (c.jdKeywords || []).forEach((k) => keywords.add(String(k)));
    if (/\d/.test(String(c.after || '')) && !/\d/.test(String(c.before || ''))) quantCount++;
  });
  const mp = moduleProgress(st);
  const beforeDiag = diagSide(st.diagnosis && st.diagnosis.before);
  const fmtScore = beforeDiag && beforeDiag.format ? numOrNull(beforeDiag.format.score) : null;
  return '<div class="cmpbar atsx-summary">'
    + '<span class="atsx-summary-ic" aria-hidden="true">✓</span>'
    + '<div class="cmpstat">优化总结：共 <b>' + n + '</b> 处改动 · 已采纳 <b>' + acc + '</b> 处'
    + (keywords.size ? ' · 补齐核心关键词 <b>+' + keywords.size + '</b>' : '')
    + (quantCount ? ' · 量化强化 <b>+' + quantCount + '</b>' : '')
    + (mp.total ? ' · 已确认板块 <b>' + mp.confirmed + '</b>/<b>' + mp.total + '</b>' : '')
    + (fmtScore != null ? ' · 格式解析率 <b>' + fmtScore + '%</b>' : '')
    + '</div>'
    + '<span class="atsx-trust">AI 仅润色表达与对齐关键词，绝不编造经历</span>'
    + '</div>';
}

function exportBarHTML(st, acc, n) {
  return '<div class="ats-export-bar atsx-exportbar">'
    + '<span>其它导出（当前采纳版 ' + acc + '/' + n + ' 处改动）：</span>'
    + '<div class="aeb-btns">'
    + '<button class="btn-ghost" type="button" data-ats-export="md">下载 Markdown</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="copy">复制纯文本</button>'
    + '</div></div>';
}

function moduleStats(changes, acc) {
  const list = changes || [];
  let accepted = 0, flagged = 0, safeTotal = 0, safeAccepted = 0;
  list.forEach((c) => {
    const on = Boolean(acc && acc[c.id]);
    if (on) accepted++;
    if (c.flagDetail) { flagged++; return; }
    safeTotal++;
    if (on) safeAccepted++;
  });
  const total = list.length;
  return { total, accepted, flagged, safeTotal, safeAccepted, allAccepted: total > 0 && accepted === total, allSkipped: accepted === 0 };
}

function plainLineHTML(sec, li, text) {
  const role = sec.roles && sec.roles[li];
  if (role === 'head') return '<div class="cvline cvsub">' + esc(text) + '</div>';
  if (role === 'bullet') return '<div class="cvline cvbul"><i aria-hidden="true">•</i><span>' + esc(text) + '</span></div>';
  return '<div class="cvline">' + esc(text) + '</div>';
}

function buildSkillsModule(sec, changes, st) {
  const beforeDiag = diagSide(st.diagnosis && st.diagnosis.before);
  const hard = beforeDiag && beforeDiag.keywords && beforeDiag.keywords.hard;
  const missCount = hard
    ? (hard.missingCount != null ? hard.missingCount : (Array.isArray(hard.missing) ? hard.missing.length : 0))
    : 0;
  const map = {};
  changes.forEach((c) => { if (!c.add) map[c.line] = c; });
  const unchangedSkills = [];
  let leftChanged = '';
  let rightChanged = '';
  sec.lines.forEach((t, li) => {
    const c = map[li];
    if (!c) { unchangedSkills.push(t); return; }
    leftChanged += cvLineLeft(c, t);
    rightChanged += cvLineRight(c, t, st.acc[c.id]);
  });
  const baseLine = unchangedSkills.length
    ? '<div class="cvline atsx-skillrow"><b>Skills:</b> <span>' + esc(unchangedSkills.join(', ')) + '</span></div>'
    : '';
  const missBadge = missCount > 0
    ? '<div class="atsx-skillmiss"><span class="cvissue"><b>⚠ 缺口</b>缺失 ' + missCount + ' 个高频岗位核心关键词</span></div>'
    : '';
  const addedChips = [];
  changes.forEach((c) => {
    if (!c.add) return;
    leftChanged += '<div class="cvline old atsx-addghost">'
      + (c.jdKeywords && c.jdKeywords.length ? '缺失关键词：' + esc(c.jdKeywords.join('、')) : '原简历技能栏未覆盖')
      + '</div>';
    rightChanged += cvLineRight(c, '', st.acc[c.id]);
    if (st.acc[c.id]) {
      const kws = (c.jdKeywords && c.jdKeywords.length) ? c.jdKeywords : [c.after];
      kws.forEach((k) => { if (k && addedChips.indexOf(k) < 0) addedChips.push(k); });
    }
  });
  const chipsHTML = addedChips.length
    ? '<div class="atsx-skillchips">'
      + addedChips.map((k) => '<span class="atsx-skillplus">[+ ' + esc(k) + ']</span>').join('')
      + '</div>'
    : '';
  return {
    left: baseLine + missBadge + leftChanged,
    right: baseLine + chipsHTML + rightChanged,
  };
}

function buildModules(st) {
  const sections = st.sections || [];
  const bySec = {};
  (st.changes || []).forEach((c) => { (bySec[c.sec] = bySec[c.sec] || []).push(c); });
  const indexed = sections.map((sec, si) => ({ sec, si }));
  indexed.sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a.sec.key);
    const ib = SECTION_ORDER.indexOf(b.sec.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return indexed.map(({ sec, si }) => {
    const changes = bySec[si] || [];
    let left = '';
    let right = '';
    if (sec.key === 'skills') {
      const sk = buildSkillsModule(sec, changes, st);
      left = sk.left;
      right = sk.right;
    } else {
      const map = {};
      changes.forEach((c) => { if (!c.add) map[c.line] = c; });
      sec.lines.forEach((t, li) => {
        const c = map[li];
        left += c ? cvLineLeft(c, t) : plainLineHTML(sec, li, t);
        right += c ? cvLineRight(c, t, st.acc[c.id]) : plainLineHTML(sec, li, t);
      });
      changes.forEach((c) => {
        if (!c.add) return;
        left += '<div class="cvline old atsx-addghost">'
          + (c.jdKeywords && c.jdKeywords.length ? '缺失：' + esc(c.jdKeywords.join('、')) : '原简历无此条')
          + '</div>';
        right += cvLineRight(c, '', st.acc[c.id]);
      });
    }
    return {
      si, key: sec.key,
      title: SECTION_HEAD[sec.key] || sec.h || '其他',
      changes, left, right,
    };
  });
}

function moduleBarHTML(mod, st) {
  if (!mod.changes.length) {
    return '<header class="atsx-modbar quiet"><span class="atsx-modtitle">' + esc(mod.title) + '</span>'
      + '<span class="atsx-modmeta">保持原文 · 无改动</span></header>';
  }
  const ms = moduleStats(mod.changes, st.acc);
  const stateCls = ms.allAccepted ? 'ok' : ms.allSkipped ? 'skip' : 'part';
  const stateText = ms.allAccepted ? '已确认' : ms.allSkipped ? '已跳过' : '部分采纳 ' + ms.accepted + '/' + ms.total;
  const canAccept = ms.safeAccepted < ms.safeTotal;
  const canSkip = ms.accepted > 0;
  const acceptTip = ms.flagged
    ? '含 ' + ms.flagged + ' 条待复核改动，采纳本模块时不会自动勾选，请在右栏逐条确认'
    : (canAccept ? '采纳本模块的全部改动' : '本模块可自动采纳的改动已全部采纳');
  const acceptLabel = canAccept
    ? '采纳本模块'
    : ms.safeTotal === 0 ? '仅需复核'
      : (ms.flagged ? '可用项已采纳' : '已全部采纳');
  const skipLabel = canSkip ? '跳过本模块' : '已全部跳过';
  const meta = '共 ' + ms.total + ' 处改动'
    + (ms.flagged ? ' · <b>' + ms.flagged + '</b> 处需复核，请逐条确认' : '');
  return '<header class="atsx-modbar">'
    + '<span class="atsx-modtitle">' + esc(mod.title) + '</span>'
    + '<span class="atsx-modmeta">' + meta + '</span>'
    + '<span class="atsx-modstate ' + stateCls + '"><i></i>' + esc(stateText) + '</span>'
    + '<div class="atsx-modacts">'
    + '<button class="atsx-modbtn primary" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="accept" title="' + esc(acceptTip) + '"' + (canAccept ? '' : ' disabled')
    + '>' + acceptLabel + '</button>'
    + '<button class="atsx-modbtn" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="skip" title="把本模块的全部改动还原为原文"' + (canSkip ? '' : ' disabled')
    + '>' + skipLabel + '</button>'
    + '</div></header>';
}

function moduleRowHTML(mod, st) {
  return '<section class="atsx-mod' + (mod.changes.length ? '' : ' unchanged') + '" data-atsmod="' + mod.si + '">'
    + moduleBarHTML(mod, st)
    + '<div class="atsx-modgrid">'
    + '<div class="atsx-pane before">' + mod.left + '</div>'
    + '<div class="atsx-pane after">' + mod.right + '</div>'
    + '</div></section>';
}

function moduleProgress(st) {
  const list = buildModules(st).filter((m) => m.changes.length);
  let confirmed = 0;
  list.forEach((m) => { if (moduleStats(m.changes, st.acc).allAccepted) confirmed++; });
  return { confirmed, total: list.length };
}

function verifyBanner(st) {
  const vf = flaggedList(st);
  if (!vf.length) return '';
  const ids = {};
  vf.forEach((f) => { if (f && f.changeId != null) ids[String(f.changeId)] = 1; });
  const n = Object.keys(ids).length || vf.length;
  const v = st.verification || (st.diagnosis && st.diagnosis.verification) || {};
  return '<div class="cmpverify"><b>' + n + '</b> 处改动未通过原文溯源（引擎 version '
    + esc(v.engineVersion || '—') + '），已默认不勾选，请逐条确认后再采纳。</div>';
}

export function cmpHTML(st) {
  const changes = st.changes || [];
  const tab = tabOf(st);
  if (!changes.length) {
    const emptyBody = tab === 'report' ? reportTabHTML(st)
      : tab === 'keywords' ? keywordsTabHTML(st)
        : tab === 'history' ? historyTabHTML()
          : '<div class="cmpacts"><div class="cmpnote">服务端这次没有返回可改写的条目（可能简历原文与该岗位 JD 已对齐）。可换岗位或调整 JD 后重试。</div>'
            + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回诊断台</button></div></div>';
    return '<div class="atsx">' + compareHeadHTML(st) + emptyBody + '</div>';
  }
  const n = changes.length;
  const acc = optAccepted(st);
  const modules = buildModules(st);
  const compareBody = verifyBanner(st)
    + '<div class="cmp atsx-cmp">'
    + '<div class="atsx-colheads">' + colHeadHTML(st, 'before') + colHeadHTML(st, 'after') + '</div>'
    + '<div class="atsx-phrow">' + paperHeadHTML(st, 'before') + paperHeadHTML(st, 'after') + '</div>'
    + modules.map((mod) => moduleRowHTML(mod, st)).join('')
    + '<div class="atsx-footrow">'
    + '<div>' + beforeFootHTML(st, n) + '</div>'
    + '<div>' + adoptHTML(st, acc, n) + '</div>'
    + '</div></div>'
    + scoreComparisonHTML(
      st.comparison, st.scoring, st.optimizationId, st.engine,
      Boolean(st.saved && !st.dirty))
    + summaryHTML(st, acc, n)
    + exportBarHTML(st, acc, n);
  const body = tab === 'report' ? reportTabHTML(st)
    : tab === 'keywords' ? keywordsTabHTML(st)
      : tab === 'history' ? historyTabHTML()
        : compareBody;
  return '<div class="atsx">' + compareHeadHTML(st) + body + '</div>';
}

export function buildRunnerHead(j, statusLabel, isDoneState) {
  return '<div class="rhead">'
    + '<button class="back" data-back="ats">' + BACK_ICON + '返回诊断台</button>'
    + '<span class="pil ' + (isDoneState ? 'done' : 'run') + '"><i></i>' + esc(statusLabel) + '</span></div>'
    + '<div class="rtop"><div class="tile">' + esc(j.i || 'A') + '</div><div>'
    + '<h2>' + esc(j.title || '目标岗位') + '</h2>'
    + '<p>' + jobMetaLine(j) + (j.payText ? ' · ' + esc(j.payText) : '') + '</p></div></div>';
}
