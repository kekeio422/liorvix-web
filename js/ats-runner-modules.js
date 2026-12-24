/* ATS 对比工作台模块行拼装（纯函数，无状态，≤400 行）：
   各简历板块（经历/项目/技能/教育/简介/证书）的左右差异行、模块批量操作头与折叠条。 */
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
  sec.lines.forEach((lineText, li) => {
    const c = map[li];
    if (!c) { unchangedSkills.push(lineText); return; }
    leftChanged += cvLineLeft(c, lineText);
    rightChanged += cvLineRight(c, lineText, st.acc[c.id]);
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
    leftChanged += '<div class="cvline old atsx-addghost">'
      + esc(c.jdKeywords && c.jdKeywords.length
        ? t('ats.runner.missingKwLine', { list: c.jdKeywords.join(t('ats.common.listSep')) })
        : t('ats.runner.skillsUncovered'))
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

export function buildModules(st) {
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
      sec.lines.forEach((lineText, li) => {
        const c = map[li];
        left += c ? cvLineLeft(c, lineText) : plainLineHTML(sec, li, lineText);
        right += c ? cvLineRight(c, lineText, st.acc[c.id]) : plainLineHTML(sec, li, lineText);
      });
      changes.forEach((c) => {
        if (!c.add) return;
        left += '<div class="cvline old atsx-addghost">'
          + esc(c.jdKeywords && c.jdKeywords.length
            ? t('ats.runner.missingLine', { list: c.jdKeywords.join(t('ats.common.listSep')) })
            : t('ats.runner.notInOrig'))
          + '</div>';
        right += cvLineRight(c, '', st.acc[c.id]);
      });
    }
    return {
      si, key: sec.key,
      short: sectionShort(sec.key, sec.h),
      title: sectionHead(sec.key, sec.h),
      changes, left, right,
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
  const acceptActive = ms.allAccepted;
  const skipActive = ms.allSkipped;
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
    + '<button class="atsx-modseg-btn accept' + (acceptActive ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="accept" title="' + esc(acceptTip) + '" aria-pressed="' + (acceptActive ? 'true' : 'false')
    + '">' + esc(t('ats.runner.acceptAll')) + '</button>'
    + '<button class="atsx-modseg-btn skip' + (skipActive ? ' on' : '') + '" type="button" data-cvmod="' + mod.si
    + '" data-cvmodmode="skip" title="' + esc(t('ats.runner.modSkipTip')) + '" aria-pressed="' + (skipActive ? 'true' : 'false')
    + '">' + esc(t('ats.runner.skipAll')) + '</button>'
    + '</div></header>';
}

export function moduleRowHTML(mod, st) {
  const ms = mod.changes.length ? moduleStats(mod.changes, st.acc) : null;
  const cls = 'atsx-mod' + (!mod.changes.length ? ' unchanged' : (ms.allSkipped ? ' mod-skipped' : ''));
  return '<section class="' + cls + '" data-atsmod="' + mod.si + '">'
    + moduleBarHTML(mod, st)
    + '<div class="atsx-modgrid">'
    + '<div class="atsx-pane before">' + mod.left + '</div>'
    + '<div class="atsx-pane after">' + mod.right + '</div>'
    + '</div></section>';
}

export function foldedStripHTML(unchanged) {
  if (!unchanged.length) return '';
  const names = unchanged.map((m) => m.short).join(t('ats.common.listSep'));
  return '<div class="atsx-folded"><span>'
    + t('ats.runner.foldedStrip', { count: '<b>' + unchanged.length + '</b>', names: esc(names) })
    + '</span>'
    + '<button type="button" class="lnkbtn" data-atsx-scope="full">' + esc(t('ats.runner.expandFull')) + '</button></div>';
}
