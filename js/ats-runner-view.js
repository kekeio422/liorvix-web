/* ATS 专注对比工作台视图（纯拼装，不碰状态，≤400 行）：
   单屏专注模式（隐藏诊断台）、顶部合并导航与上下文、板块快速筛选与「仅看改动 / 完整简历」切换、
   统一「✓ 采纳 / ✕ 跳过」双态模块头与单条控制、底部吸底保存与导出操作坞。 */
import { esc, jobMetaLine, tileLogoHTML } from './ui.js';
import { cvLineLeft, cvLineRight } from './ats-diff-render.js';
import { scoreComparisonHTML } from './ats-export.js';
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

const SECTION_SHORT = {
  education: '教育背景',
  projects: '项目经历',
  experience: '工作经历',
  skills: '技能清单',
  summary: '个人简介',
  certifications: '证书资质',
  contact: '联系方式',
};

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
  if (st && st.saving) return { text: '保存中…', done: false };
  if (st && st.scoring) return { text: '重评中…', done: false };
  if (st && st.saved && st.dirty) return { text: '有未保存更改', done: false };
  if (st && st.j && /^历史版本/.test(String(st.j.level || ''))) return { text: '历史版本', done: true };
  return (st && st.saved) ? { text: '已保存定稿', done: true } : { text: '待确认', done: false };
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

function compareHeadHTML(st, scopeHTML) {
  const sc = scoreState(st);
  const resume = resumeNameOf(st);
  const target = targetLabel(st);
  const status = statusOf(st);
  const tab = tabOf(st);
  const isSavedCompare = Boolean(st.saved && !st.dirty && tab === 'compare' && (st.changes || []).length);
  const canExport = Boolean(st.resumeData);
  const ctxParts = [target, resume].filter(Boolean);
  const subHTML = ctxParts.length
    ? '<p class="atsx-sub" title="' + esc(ctxParts.join(' · ')) + '">' + esc(ctxParts.join(' · ')) + '</p>'
    : '';
  return '<header class="atsx-head">'
    + '<div class="atsx-headmain">'
    + '<div class="atsx-crumbrow">'
    + '<button class="atsx-back" type="button" data-back="ats">' + BACK_ICON + '返回诊断台</button>'
    + '<button class="atsx-back atsx-back-list" type="button" data-ats-back-queue>返回列表</button>'
    + '<span class="pil ' + (status.done ? 'done' : 'run') + '"><i></i>' + esc(status.text) + '</span>'
    + '</div>'
    + '<h2>ATS 简历优化 · 左右对比</h2>'
    + subHTML
    + '</div>'
    + '<div class="atsx-actions">'
    + scoreChipHTML(sc)
    + (st && st.j && Number(st.j.id) > 0
      ? '<button class="btn-ghost atsx-jobinfo jinfo-btn" type="button" data-job-info="' + esc(String(st.j.id)) + '">岗位信息</button>'
      : '')
    + '<button class="btn-ghost atsx-regen" type="button" data-atsd-go title="按当前目标重新优化，会消耗积分">'
    + REGEN_ICON + '重新生成</button>'
    + (canExport && !isSavedCompare
      ? '<button class="btn-ghost atsx-exp" type="button" data-ats-export="pdf">' + DOWNLOAD_ICON + 'PDF</button>'
        + '<button class="btn-lime atsx-exp" type="button" data-ats-export="docx">' + DOWNLOAD_ICON + '导出 .docx</button>'
      : '')
    + '</div></header>'
    + '<div class="atsx-navrow">' + tabsHTML(st) + (scopeHTML || '') + '</div>';
}

function paperHeadHTML(st, side) {
  const sc = scoreState(st);
  const isLeft = side === 'before';
  const score = isLeft ? sc.before : sc.after;
  const grade = isLeft ? sc.beforeGrade : sc.afterGrade;
  const label = isLeft ? sc.beforeLabel : sc.afterLabel;
  const diff = sc.before != null && sc.after != null ? sc.after - sc.before : null;
  const note = !isLeft && score != null && sc.afterSource === 'diagnosis' ? '全量参考' : label;
  return '<div class="ph atsx-ph ' + side + '">'
    + '<span class="atsx-phaside"><i aria-hidden="true"></i>'
    + (isLeft ? '优化前 · 原简历内容' : 'AI 优化后 · 智能润色版本') + '</span>'
    + '<span class="atsx-phmeta">' + scorePill(score, grade, note)
    + (!isLeft && diff != null && diff > 0 ? '<span class="atsx-delta">✓ 提升 +' + diff + ' 分</span>' : '')
    + '</span></div>';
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
  let leftChanged = '', rightChanged = '';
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
  return { left: baseLine + missBadge + leftChanged, right: baseLine + chipsHTML + rightChanged };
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
    let left = '', right = '';
    if (sec.key === 'skills') {
      const sk = buildSkillsModule(sec, changes, st);
      left = sk.left; right = sk.right;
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
      short: SECTION_SHORT[sec.key] || sec.h || '其他',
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
  const stateText = ms.allAccepted
    ? '✓ 已全采纳 ' + ms.accepted + '/' + ms.total
    : ms.allSkipped
      ? '✕ 已跳过 0/' + ms.total
      : '◐ 部分采纳 ' + ms.accepted + '/' + ms.total;
  const acceptActive = ms.allAccepted;
  const skipActive = ms.allSkipped;
  const acceptTip = ms.flagged
    ? '含 ' + ms.flagged + ' 条需复核改动，整块采纳不会自动勾选，请在下方逐条确认'
    : '采纳本板块全部改动';
  const meta = '共 ' + ms.total + ' 处改动'
    + (ms.flagged ? ' · <b>' + ms.flagged + '</b> 处需复核' : '');
  return '<header class="atsx-modbar">'
    + '<span class="atsx-modtitle">' + esc(mod.title) + '</span>'
    + '<span class="atsx-modmeta">' + meta + '</span>'
    + '<span class="atsx-modstate ' + stateCls + '">' + esc(stateText) + '</span>'
    + '<div class="atsx-modseg" role="group" aria-label="' + esc(mod.short) + ' 批量操作">'
    + '<button class="atsx-modseg-btn accept' + (acceptActive ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="accept" title="' + esc(acceptTip) + '" aria-pressed="' + (acceptActive ? 'true' : 'false')
    + '">✓ 全部采纳</button>'
    + '<button class="atsx-modseg-btn skip' + (skipActive ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="skip" title="将本板块全部改动还原为原简历原文" aria-pressed="' + (skipActive ? 'true' : 'false')
    + '">✕ 全部跳过</button>'
    + '</div></header>';
}

function moduleRowHTML(mod, st) {
  const ms = mod.changes.length ? moduleStats(mod.changes, st.acc) : null;
  const cls = 'atsx-mod' + (!mod.changes.length ? ' unchanged' : (ms.allSkipped ? ' mod-skipped' : ''));
  return '<section class="' + cls + '" data-atsmod="' + mod.si + '">'
    + moduleBarHTML(mod, st)
    + '<div class="atsx-modgrid">'
    + '<div class="atsx-pane before">' + mod.left + '</div>'
    + '<div class="atsx-pane after">' + mod.right + '</div>'
    + '</div></section>';
}

function scopeSegHTML(st, modules) {
  const changed = modules.filter((m) => m.changes.length);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  return '<div class="atsx-scopeseg" role="group" aria-label="对比显示范围">'
    + '<button type="button" class="atsx-scopebtn' + (scope === 'changes' ? ' on' : '') + '" data-atsx-scope="changes" aria-pressed="'
    + (scope === 'changes' ? 'true' : 'false') + '">仅看改动 (' + changed.length + ')</button>'
    + '<button type="button" class="atsx-scopebtn' + (scope === 'full' ? ' on' : '') + '" data-atsx-scope="full" aria-pressed="'
    + (scope === 'full' ? 'true' : 'false') + '">完整简历 (' + modules.length + ')</button>'
    + '</div>';
}

function sectionPillsHTML(st, modules, n) {
  const changed = modules.filter((m) => m.changes.length);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  const secFilter = st.secFilter || 'all';
  const pills = ['<button type="button" class="atsx-secpill' + (secFilter === 'all' && scope === 'changes' ? ' on' : '')
    + '" data-atsx-sec="all">全部改动 <b>' + n + '</b></button>'];
  changed.forEach((m) => {
    const ms = moduleStats(m.changes, st.acc);
    const dot = ms.allAccepted ? 'ok' : ms.allSkipped ? 'skip' : 'part';
    pills.push('<button type="button" class="atsx-secpill' + (secFilter === m.key ? ' on' : '')
      + '" data-atsx-sec="' + esc(m.key) + '"><i class="' + dot + '" aria-hidden="true"></i>'
      + esc(m.short) + ' <b>' + ms.accepted + '/' + ms.total + '</b></button>');
  });
  return '<div class="atsx-secbar"><div class="atsx-secpills" role="group" aria-label="按板块筛选改动">' + pills.join('') + '</div></div>';
}

function foldedStripHTML(unchanged) {
  if (!unchanged.length) return '';
  const names = unchanged.map((m) => m.short).join('、');
  return '<div class="atsx-folded"><span>已折叠 <b>' + unchanged.length + '</b> 个无改动板块（'
    + esc(names) + '）</span>'
    + '<button type="button" class="lnkbtn" data-atsx-scope="full">展开完整简历对照</button></div>';
}

function actionDockHTML(st, acc, n) {
  const keywords = new Set();
  let quantCount = 0;
  (st.changes || []).forEach((c) => {
    if (!st.acc[c.id]) return;
    (c.jdKeywords || []).forEach((k) => keywords.add(String(k)));
    if (/\d/.test(String(c.after || '')) && !/\d/.test(String(c.before || ''))) quantCount++;
  });
  const beforeDiag = diagSide(st.diagnosis && st.diagnosis.before);
  const fmtScore = beforeDiag && beforeDiag.format ? numOrNull(beforeDiag.format.score) : null;
  const sc = scoreState(st);
  const statLine = '<div class="cmpstat">共 <b>' + n + '</b> 处改动 · 已采纳 <b>' + acc + '</b> 处'
    + (keywords.size ? ' · 关键词 <b>+' + keywords.size + '</b>' : '')
    + (quantCount ? ' · 量化 <b>+' + quantCount + '</b>' : '')
    + (fmtScore != null ? ' · 格式 <b>' + fmtScore + '%</b>' : '')
    + '</div>';
  const savedClean = Boolean(st.saved && !st.dirty);
  let statusHint = '<span class="atsx-dock-note">跳过项自动还原原文 · 保存后按当前采纳版零积分重评</span>';
  if (st.saving) {
    statusHint = '<span class="atsx-dock-note is-busy">正在保存当前采纳版本…</span>';
  } else if (st.scoring) {
    statusHint = '<span class="atsx-dock-note is-busy">已保存，正在按当前版本同口径重评分数…</span>';
  } else if (st.saved && st.dirty) {
    statusHint = '<span class="atsx-dock-note is-dirty">● 你修改了采纳项，点击「保存更新」以重新计分</span>';
  } else if (savedClean) {
    const scoreTxt = sc.before != null && sc.after != null
      ? '最新评分 ' + sc.before + ' → ' + sc.after + ' 分'
      : (sc.after != null ? '当前评分 ' + sc.after + '/100' : '服务端已归档当前版本');
    statusHint = '<span class="atsx-dock-note is-ok">✓ 已保存定稿 · ' + esc(scoreTxt) + '</span>';
  }
  let primaryBtns = '';
  if (st.saving) {
    primaryBtns = '<button class="btn-lime" type="button" data-cvsave disabled>保存中…</button>';
  } else if (savedClean) {
    primaryBtns = '<button class="btn-ghost" type="button" data-back="ats">返回诊断台</button>'
      + '<button class="btn-ghost atsx-saved-btn" type="button" data-cvsave disabled>✓ 已保存定稿</button>';
  } else if (st.saved && st.dirty) {
    primaryBtns = '<button class="btn-ghost" type="button" data-back="ats">返回诊断台</button>'
      + '<button class="btn-lime" type="button" data-cvsave>保存更新并重评</button>';
  } else {
    primaryBtns = '<button class="btn-ghost" type="button" data-cvdiscard>放弃</button>'
      + '<button class="btn-lime" type="button" data-cvsave>✓ 采纳此版本 · 保存优化</button>';
  }
  return '<div class="atsx-dock' + (savedClean ? ' is-saved' : '') + '"><div class="atsx-dock-l">' + statLine + statusHint + '</div>'
    + '<div class="atsx-dock-r">'
    + '<button class="btn-ghost atsx-dock-exp" type="button" data-ats-export="md">MD</button>'
    + '<button class="btn-ghost atsx-dock-exp" type="button" data-ats-export="copy">复制</button>'
    + primaryBtns + '</div></div>';
}

function verifyBanner(st) {
  const vf = flaggedList(st);
  if (!vf.length) return '';
  const ids = {};
  vf.forEach((f) => { if (f && f.changeId != null) ids[String(f.changeId)] = 1; });
  const n = Object.keys(ids).length || vf.length;
  const v = st.verification || (st.diagnosis && st.diagnosis.verification) || {};
  return '<div class="cmpverify"><b>' + n + '</b> 处改动未通过原文溯源（引擎 version '
    + esc(v.engineVersion || '—') + '），已默认跳过，请核对原文依据后再决定是否采纳。</div>';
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
    return '<div class="atsx">' + compareHeadHTML(st, '') + emptyBody + '</div>';
  }
  const n = changes.length;
  const acc = optAccepted(st);
  const modules = buildModules(st);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  const secFilter = st.secFilter || 'all';
  const unchanged = modules.filter((m) => !m.changes.length);
  const visible = scope === 'full'
    ? modules
    : modules.filter((m) => m.changes.length && (secFilter === 'all' || m.key === secFilter));
  const savedClean = Boolean(st.saved && !st.dirty);
  const scoreCard = scoreComparisonHTML(
    st.comparison, st.scoring, st.optimizationId, st.engine, savedClean,
    { mockJobKey: st.k || '' });
  const compareBody = (savedClean ? scoreCard : '')
    + verifyBanner(st)
    + '<div class="cmp atsx-cmp">'
    + sectionPillsHTML(st, modules, n)
    + '<div class="atsx-phrow">' + paperHeadHTML(st, 'before') + paperHeadHTML(st, 'after') + '</div>'
    + visible.map((mod) => moduleRowHTML(mod, st)).join('')
    + (scope === 'changes' && secFilter === 'all' ? foldedStripHTML(unchanged) : '')
    + '</div>'
    + (!savedClean ? scoreCard : '')
    + actionDockHTML(st, acc, n);
  const body = tab === 'report' ? reportTabHTML(st)
    : tab === 'keywords' ? keywordsTabHTML(st)
      : tab === 'history' ? historyTabHTML()
        : compareBody;
  const scopeHTML = tab === 'compare' ? scopeSegHTML(st, modules) : '';
  return '<div class="atsx">' + compareHeadHTML(st, scopeHTML) + body + '</div>';
}

export function buildRunnerHead(j, statusLabel, isDoneState, type) {
  const isMock = type === 'mock';
  const backTarget = isMock ? 'mock' : 'ats';
  const backLabel = isMock ? '返回列表' : '返回诊断台';
  return '<div class="rhead">'
    + '<button class="back" data-back="' + backTarget + '">' + BACK_ICON + backLabel + '</button>'
    + '<span class="pil ' + (isDoneState ? 'done' : 'run') + '"><i></i>' + esc(statusLabel) + '</span></div>'
    + '<div class="rtop">' + tileLogoHTML(j) + '<div>'
    + '<h2>' + esc(j.title || '目标岗位') + '</h2>'
    + '<p>' + jobMetaLine(j) + (j.payText ? ' · ' + esc(j.payText) : '') + '</p></div></div>';
}
