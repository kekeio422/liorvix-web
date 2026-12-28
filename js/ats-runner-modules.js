/* ATS 对比工作台模块行拼装（纯函数，无状态，≤400 行）：
   - 「仅看改动」默认模式：逐条 1-to-1 水平对齐对照行，左侧展示条目上下文与原文、右侧直接仅展示修改后卡片（零重复原文）
   - 「完整简历」模式：就地替换所有被改写行，未改动行柔化展示便于通读全文 */
import { esc } from './ui.js';
import { t } from './i18n-mod.js';
import { cvLineLeft, cvLineRight } from './ats-diff-render.js';
import { diagSide } from './ats-compare-tabs.js';

const SECTION_ORDER = ['education', 'projects', 'experience', 'skills', 'summary', 'certifications', 'contact'];

function sectionHead(key, fallback) {
  switch (key) {
    case 'education': return t('ats.sec.head.education');
    case 'projects': return t('ats.sec.head.projects');
    case 'experience': return t('ats.sec.head.experience');
    case 'skills': return t('ats.sec.head.skills');
    case 'summary': return t('ats.sec.head.summary');
    case 'certifications': return t('ats.sec.head.certifications');
    case 'contact': return t('ats.sec.head.contact');
    default: return fallback || t('ats.sec.other');
  }
}

function sectionShort(key, fallback) {
  switch (key) {
    case 'education': return t('ats.sec.short.education');
    case 'projects': return t('ats.sec.short.projects');
    case 'experience': return t('ats.sec.short.experience');
    case 'skills': return t('ats.sec.short.skills');
    case 'summary': return t('ats.sec.short.summary');
    case 'certifications': return t('ats.sec.short.certifications');
    case 'contact': return t('ats.sec.short.contact');
    default: return fallback || t('ats.sec.other');
  }
}

export function moduleStats(changes, acc) {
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

function plainLineHTML(sec, li, text, quiet) {
  const role = sec.roles && sec.roles[li];
  const q = quiet ? ' is-same' : '';
  if (role === 'head') return '<div class="cvline cvsub' + q + '">' + esc(text) + '</div>';
  if (role === 'bullet') return '<div class="cvline cvbul' + q + '"><i aria-hidden="true">•</i><span>' + esc(text) + '</span></div>';
  return '<div class="cvline' + q + '">' + esc(text) + '</div>';
}

function matchedSetOf(changes) {
  const firstByLine = {};
  const covered = new Set();
  (changes || []).forEach((c) => {
    if (c.add) return;
    const arr = Array.isArray(c.matchedLines) && c.matchedLines.length ? c.matchedLines : [c.line];
    arr.forEach((li, idx) => {
      if (li == null || li < 0) return;
      covered.add(li);
      if (idx === 0) firstByLine[li] = c;
    });
  });
  return { firstByLine, covered };
}

function origTextOf(c, sec) {
  if (c.origText) return c.origText;
  if (!c.add && sec && Array.isArray(sec.lines) && sec.lines[c.line] != null) return sec.lines[c.line];
  return c.before || '';
}

function addGhostHTML(c, isSkills) {
  const txt = c.jdKeywords && c.jdKeywords.length
    ? (isSkills
      ? t('ats.runner.missingKwLine', { list: c.jdKeywords.join(t('ats.common.listSep')) })
      : t('ats.runner.missingLine', { list: c.jdKeywords.join(t('ats.common.listSep')) }))
    : (isSkills ? t('ats.runner.skillsUncovered') : t('ats.runner.notInOrig'));
  return '<div class="cvline old atsx-addghost">' + esc(txt) + '</div>';
}

function buildSkillsModule(sec, changes, st, isFull) {
  const beforeDiag = diagSide(st.diagnosis && st.diagnosis.before);
  const hard = beforeDiag && beforeDiag.keywords && beforeDiag.keywords.hard;
  const missCount = hard
    ? (hard.missingCount != null ? hard.missingCount : (Array.isArray(hard.missing) ? hard.missing.length : 0))
    : 0;
  const { firstByLine, covered } = matchedSetOf(changes);
  const unchangedSkills = [];
  const pairs = [];
  sec.lines.forEach((lineText, li) => {
    if (!covered.has(li)) { unchangedSkills.push(lineText); return; }
    const c = firstByLine[li];
    if (!c) return;
    const orig = origTextOf(c, sec);
    pairs.push({ left: cvLineLeft(c, orig), right: cvLineRight(c, orig, st.acc[c.id]) });
  });
  const baseLine = unchangedSkills.length
    ? '<div class="cvline atsx-skillrow"><b>' + esc(t('ats.runner.skillsInline')) + '</b> <span>' + esc(unchangedSkills.join(', ')) + '</span></div>'
    : '';
  const missBadge = missCount > 0
    ? '<div class="atsx-skillmiss"><span class="cvissue"><b>' + esc(t('ats.runner.gapTag')) + '</b>' + esc(t('ats.runner.gapCountMsg', { count: missCount })) + '</span></div>'
    : '';
  const addedChips = [];
  changes.forEach((c) => {
    if (!c.add) return;
    pairs.push({ left: addGhostHTML(c, true), right: cvLineRight(c, '', st.acc[c.id]) });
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

  if (!isFull && changes.length) {
    const leftHead = baseLine + missBadge;
    const rightHead = chipsHTML;
    const headPairs = pairs.map((p, idx) => ({
      left: (idx === 0 ? leftHead : '') + p.left,
      right: (idx === 0 ? rightHead : '') + p.right,
    }));
    return { pairs: headPairs, left: '', right: '', unchangedCount: 0 };
  }
  const leftAll = baseLine + missBadge + pairs.map((p) => p.left).join('');
  const rightAll = (isFull ? baseLine : '') + chipsHTML + pairs.map((p) => p.right).join('');
  return { pairs: null, left: leftAll, right: rightAll, unchangedCount: 0 };
}

function buildSectionPairs(sec, changes, st) {
  const { covered } = matchedSetOf(changes);
  const ordered = changes.slice().sort((a, b) => (a.line - b.line) || (a.id - b.id));
  let prevHead = '';
  const pairs = ordered.map((c) => {
    const orig = origTextOf(c, sec);
    const head = c.entryHead || '';
    const ctxHTML = head && head !== prevHead
      ? '<div class="cvctx">' + esc(head) + '</div>'
      : '';
    if (head) prevHead = head;
    return {
      left: ctxHTML + (c.add ? addGhostHTML(c, false) : cvLineLeft(c, orig)),
      right: cvLineRight(c, c.add ? '' : orig, st.acc[c.id]),
    };
  });
  let unchangedCount = 0;
  sec.lines.forEach((_, li) => {
    if (covered.has(li)) return;
    if (sec.roles && sec.roles[li] === 'head') return;
    unchangedCount++;
  });
  return { pairs, unchangedCount };
}

function buildSectionFull(sec, changes, st) {
  const { firstByLine, covered } = matchedSetOf(changes);
  let left = '', right = '';
  sec.lines.forEach((lineText, li) => {
    if (covered.has(li)) {
      const c = firstByLine[li];
      if (!c) return;
      const orig = origTextOf(c, sec);
      left += cvLineLeft(c, orig);
      right += cvLineRight(c, orig, st.acc[c.id]);
      return;
    }
    left += plainLineHTML(sec, li, lineText, false);
    right += plainLineHTML(sec, li, lineText, changes.length > 0);
  });
  changes.forEach((c) => {
    if (!c.add) return;
    left += addGhostHTML(c, false);
    right += cvLineRight(c, '', st.acc[c.id]);
  });
  return { left, right };
}

export function buildModules(st) {
  const sections = st.sections || [];
  const isFull = st.scope === 'full';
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
    let left = '', right = '', pairs = null, unchangedCount = 0;
    if (sec.key === 'skills') {
      const sk = buildSkillsModule(sec, changes, st, isFull);
      pairs = sk.pairs; left = sk.left; right = sk.right; unchangedCount = sk.unchangedCount;
    } else if (!isFull && changes.length) {
      const res = buildSectionPairs(sec, changes, st);
      pairs = res.pairs; unchangedCount = res.unchangedCount;
    } else {
      const res = buildSectionFull(sec, changes, st);
      left = res.left; right = res.right;
    }
    return {
      si, key: sec.key,
      short: sectionShort(sec.key, sec.h),
      title: sectionHead(sec.key, sec.h),
      changes, pairs, left, right, unchangedCount,
    };
  });
}

function moduleBarHTML(mod, st) {
  if (!mod.changes.length) {
    return '<header class="atsx-modbar quiet"><span class="atsx-modtitle">' + esc(mod.title) + '</span>'
      + '<span class="atsx-modmeta">' + esc(t('ats.runner.unchangedMeta')) + '</span></header>';
  }
  const ms = moduleStats(mod.changes, st.acc);
  const stateCls = ms.allAccepted ? 'ok' : ms.allSkipped ? 'skip' : 'part';
  const stateText = ms.allAccepted
    ? t('ats.runner.modAllAccepted', { accepted: ms.accepted, total: ms.total })
    : ms.allSkipped
      ? t('ats.runner.modAllSkipped', { total: ms.total })
      : t('ats.runner.modPartial', { accepted: ms.accepted, total: ms.total });
  const acceptTip = ms.flagged
    ? t('ats.runner.modAcceptTipFlagged', { count: ms.flagged })
    : t('ats.runner.modAcceptTip');
  const meta = esc(t('ats.runner.modChangeCount', { count: ms.total }))
    + (ms.flagged ? ' · <b>' + ms.flagged + '</b> ' + esc(t('ats.runner.modFlaggedUnit')) : '');
  return '<header class="atsx-modbar">'
    + '<span class="atsx-modtitle">' + esc(mod.title) + '</span>'
    + '<span class="atsx-modmeta">' + meta + '</span>'
    + '<span class="atsx-modstate ' + stateCls + '">' + esc(stateText) + '</span>'
    + '<div class="atsx-modseg" role="group" aria-label="' + esc(t('ats.runner.modBatchAria', { section: mod.short })) + '">'
    + '<button class="atsx-modseg-btn accept' + (ms.allAccepted ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="accept" title="' + esc(acceptTip) + '" aria-pressed="' + (ms.allAccepted ? 'true' : 'false')
    + '">' + esc(t('ats.runner.acceptAll')) + '</button>'
    + '<button class="atsx-modseg-btn skip' + (ms.allSkipped ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="skip" title="' + esc(t('ats.runner.modSkipTip')) + '" aria-pressed="' + (ms.allSkipped ? 'true' : 'false')
    + '">' + esc(t('ats.runner.skipAll')) + '</button>'
    + '</div></header>';
}

export function moduleRowHTML(mod, st) {
  const ms = mod.changes.length ? moduleStats(mod.changes, st.acc) : null;
  const cls = 'atsx-mod' + (!mod.changes.length ? ' unchanged' : (ms.allSkipped ? ' mod-skipped' : ''));
  let bodyHTML = '';
  if (Array.isArray(mod.pairs) && mod.pairs.length) {
    bodyHTML = '<div class="atsx-pairs">'
      + mod.pairs.map((p) => '<div class="atsx-diffpair">'
        + '<div class="atsx-pane before">' + p.left + '</div>'
        + '<div class="atsx-pane after">' + p.right + '</div>'
        + '</div>').join('')
      + '</div>';
    if (mod.unchangedCount > 0) {
      bodyHTML += '<div class="atsx-modmore"><span>'
        + t('ats.runner.modUnchangedHint', { count: '<b>' + mod.unchangedCount + '</b>' })
        + '</span><button type="button" class="lnkbtn" data-atsx-scope="full">'
        + esc(t('ats.runner.expandFull')) + '</button></div>';
    }
  } else {
    bodyHTML = '<div class="atsx-modgrid">'
      + '<div class="atsx-pane before">' + mod.left + '</div>'
      + '<div class="atsx-pane after">' + mod.right + '</div>'
      + '</div>';
  }
  return '<section class="' + cls + '" data-atsmod="' + mod.si + '">'
    + moduleBarHTML(mod, st)
    + bodyHTML
    + '</section>';
}

export function foldedStripHTML(unchanged) {
  if (!unchanged.length) return '';
  const names = unchanged.map((m) => m.short).join(t('ats.common.listSep'));
  return '<div class="atsx-folded"><span>'
    + t('ats.runner.foldedStrip', { count: '<b>' + unchanged.length + '</b>', names: esc(names) })
    + '</span>'
    + '<button type="button" class="lnkbtn" data-atsx-scope="full">' + esc(t('ats.runner.expandFull')) + '</button></div>';
}
