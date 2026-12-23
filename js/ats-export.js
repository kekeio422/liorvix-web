// ATS optimization pure helpers: apply change acceptance, same-scale score comparison UI, and resume export.
import { esc, toast } from './ui.js';
import { t, htmlLang } from './i18n-mod.js';

const KNOWN_SECTIONS = new Set(['summary', 'skills', 'experience', 'education', 'projects', 'certifications', 'contact']);

function sectionLabel(secKey, fallbackKey) {
  switch (secKey) {
    case 'summary': return t('ats.sec.summary');
    case 'skills': return t('ats.sec.skills');
    case 'experience': return t('ats.sec.experience');
    case 'education': return t('ats.sec.education');
    case 'projects': return t('ats.sec.projects');
    case 'certifications': return t('ats.sec.certifications');
    case 'contact': return t('ats.sec.contact');
    default: return fallbackKey === 'change' ? t('ats.sec.change') : t('ats.sec.other');
  }
}

export function sectionsFromOriginal(od) {
  od = od || {};
  const sections = [];
  function push(k, h, lines, roles) {
    const clean = [];
    const cleanRoles = [];
    (lines || []).forEach((x, idx) => {
      const s = String(x || '').trim();
      if (!s) return;
      clean.push(s);
      cleanRoles.push((roles && roles[idx]) || 'plain');
    });
    if (clean.length) sections.push({ key: k, h, lines: clean, roles: cleanRoles });
  }
  const edu = [];
  (od.education || []).forEach((e) => {
    edu.push([e.school, e.degree, e.major, e.period, e.gpa ? 'GPA: ' + e.gpa : ''].filter(Boolean).join(' — '));
  });
  push('education', sectionLabel('education'), edu, edu.map(() => 'plain'));
  const proj = [];
  const projRoles = [];
  (od.projects || []).forEach((p) => {
    const head = [p.name, p.role, p.period].filter(Boolean).join(' · ');
    if (head) { proj.push(head); projRoles.push('head'); }
    if (p.description) { proj.push(String(p.description)); projRoles.push('bullet'); }
    (p.highlights || []).forEach((x) => { proj.push(String(x)); projRoles.push('bullet'); });
  });
  push('projects', sectionLabel('projects'), proj, projRoles);
  const exp = [];
  const expRoles = [];
  (od.experience || []).forEach((e) => {
    const head = [e.title, e.company, e.location, e.period].filter(Boolean).join(' — ');
    if (head) { exp.push(head); expRoles.push('head'); }
    (e.highlights || []).forEach((x) => { exp.push(String(x)); expRoles.push('bullet'); });
  });
  push('experience', sectionLabel('experience'), exp, expRoles);
  push('skills', sectionLabel('skills'), (od.skills || []).map(String));
  push('summary', sectionLabel('summary'), [od.summary]);
  push('certifications', sectionLabel('certifications'), (od.certifications || []).map(String));
  return sections;
}

export function mapRealOptimization(data) {
  const sections = sectionsFromOriginal(data.original_data || {});
  function sectionIndex(secKey) {
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].key === secKey) return i;
    }
    sections.push({ key: secKey, h: sectionLabel(secKey), lines: [] });
    return sections.length - 1;
  }
  const changes = [];
  (data.change_items || []).forEach((item, idx) => {
    let secKey = String(item.section || '').toLowerCase();
    if (!KNOWN_SECTIONS.has(secKey)) secKey = 'summary';
    const sec = sectionIndex(secKey);
    const before = String(item.before || '').trim();
    let line = -1;
    if (before) {
      sections[sec].lines.some((text, li) => {
        if (text.trim() === before || text.indexOf(before) > -1) { line = li; return true; }
        return false;
      });
    }
    const add = !before || line < 0;
    changes.push({
      id: idx, sec, line: add ? sections[sec].lines.length : line, add,
      before, after: String(item.after || ''), kind: sectionLabel(secKey, 'change'),
      label: String(item.title || '').slice(0, 40), w: 4,
      serverId: item.id, section: secKey, title: item.title, rationale: item.rationale,
      status: item.status || 'accepted',
      evidence: String(item.evidence || ''),
      /* 后端字段是 snake_case 的 jd_keywords（contract §2），内部统一成 jdKeywords 渲染。 */
      jdKeywords: Array.isArray(item.jd_keywords) ? item.jd_keywords.map(String).filter(Boolean) : [],
    });
  });
  return { sections, changes };
}

/* verification.flagged → { changeId: detail }。命中的改动前端默认不勾选。 */
export function verificationFlags(data) {
  const map = {};
  const list = (data && data.verification && data.verification.flagged) || [];
  (Array.isArray(list) ? list : []).forEach((f) => {
    if (!f || f.changeId == null) return;
    map[String(f.changeId)] = String(f.detail || '') || t('ats.verify.missingEvidence');
  });
  return map;
}

export { changeType, cvLineLeft, cvLineRight, formatDiffTextHTML } from './ats-diff-render.js';

function scoreDims() {
  return [
    { k: 'ats', label: t('ats.dim.ats') },
    { k: 'keywords', label: t('ats.dim.keywordsHit') },
    { k: 'experience', label: t('ats.dim.experience') },
    { k: 'evidence', label: t('ats.dim.evidence') },
    { k: 'region', label: t('ats.dim.region') },
    { k: 'profile_fit', label: t('ats.dim.profile_fit') },
  ];
}

function splitSkillList(text) {
  return String(text || '').split(/[,;，；、·|]/).map((x) => x.trim()).filter(Boolean);
}

export function applyAcceptedResume(data, changes, acc) {
  const out = JSON.parse(JSON.stringify(data || {}));
  const list = Array.isArray(changes) ? changes : [];
  const accepted = acc || {};
  function replaceText(value) {
    if (typeof value !== 'string') return value;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (accepted[c.id] || !c.after) continue;
      if (value.indexOf(c.after) > -1) value = value.replace(c.after, c.before || '');
    }
    return value;
  }
  list.forEach((c) => {
    if (accepted[c.id] || !c.after) return;
    if (c.section === 'skills') {
      const afterSkills = splitSkillList(c.after), beforeSkills = splitSkillList(c.before);
      const nextSkills = [];
      (out.skills || []).forEach((skill) => {
        let text = String(skill);
        if (afterSkills.indexOf(text) > -1 || text === c.after) {
          if (beforeSkills.indexOf(text) < 0) beforeSkills.forEach((x) => { if (nextSkills.indexOf(x) < 0) nextSkills.push(x); });
          return;
        }
        if (text.indexOf(c.after) > -1) {
          text = text.replace(c.after, c.before || '');
          splitSkillList(text).forEach((x) => { if (nextSkills.indexOf(x) < 0) nextSkills.push(x); });
          return;
        }
        if (nextSkills.indexOf(text) < 0) nextSkills.push(text);
      });
      beforeSkills.forEach((x) => {
        if ((out.skills || []).indexOf(x) > -1 && nextSkills.indexOf(x) < 0) nextSkills.push(x);
      });
      out.skills = nextSkills;
      return;
    }
    if (c.section === 'summary') { out.summary = replaceText(out.summary); return; }
    if (c.section === 'experience') {
      (out.experience || []).forEach((entry) => {
        entry.title = replaceText(entry.title);
        entry.company = replaceText(entry.company);
        entry.highlights = (entry.highlights || []).map(replaceText).filter(Boolean);
      });
    } else if (c.section === 'projects') {
      (out.projects || []).forEach((entry) => {
        entry.name = replaceText(entry.name);
        entry.description = replaceText(entry.description);
        entry.highlights = (entry.highlights || []).map(replaceText).filter(Boolean);
      });
    } else if (c.section === 'education') {
      (out.education || []).forEach((entry) => {
        entry.degree = replaceText(entry.degree);
        entry.major = replaceText(entry.major);
      });
    } else if (c.section === 'certifications') {
      out.certifications = (out.certifications || []).map(replaceText).filter(Boolean);
    }
  });
  return out;
}

export function scoreComparisonHTML(comparison, loading, optimizationId, engine, canScore, opts) {
  if (!optimizationId) return '';
  const o = opts || {};
  const isSaved = Boolean(canScore);
  const mockBtn = o.mockJobKey
    ? '<button class="btn-ghost atsx-loop-mock" type="button" data-ats-to-mock="' + esc(o.mockJobKey) + '">' + esc(t('ats.score.goMockJob')) + '</button>'
    : '';
  const loopActions = isSaved
    ? '<div class="ass-next">'
      + '<button class="btn-lime" type="button" data-ats-export="docx">' + esc(t('ats.export.docxFull')) + '</button>'
      + '<button class="btn-ghost" type="button" data-ats-export="pdf">' + esc(t('ats.export.pdfFull')) + '</button>'
      + mockBtn
      + '<button class="btn-ghost" type="button" data-back="ats">' + esc(t('ats.nav.backDiag')) + '</button>'
      + '</div>'
    : '';
  /* 引擎快照重评（迁移 0193）零积分；旧记录回退 LLM 评分。只在真是引擎时标注。 */
  const engineLine = engine && engine.mode === 'engine'
    ? '<em class="ass-engine">' + esc(t('ats.score.engineZeroCredit')) + '</em>'
    : '';
  if (!comparison) {
    /* 评分接口读的是服务端 reviewed_content。没保存时它还是模型生成的全量版本，
       不是用户此刻逐条采纳的版本；此时给按钮会算出一个「不是当前版本」的分数。 */
    if (!canScore) {
      return '<div class="ats-score-card atsx-score-slim" id="atsScoreCard">'
        + '<div class="ass-head"><div><strong>' + esc(t('ats.score.title')) + '</strong>'
        + '<span>' + esc(t('ats.score.saveFirstHint')) + '</span></div></div></div>';
    }
    return '<div class="ats-score-card atsx-loop-card" id="atsScoreCard">'
      + '<div class="ass-head"><div class="ass-status-col">'
      + '<div class="savedbar ass-saved-pill"><b>' + esc(t('ats.score.savedBadge')) + '</b>'
      + '<span>' + esc(loading ? t('ats.score.rescoringHint') : t('ats.score.archivedHint')) + '</span></div>'
      + '<span class="ass-sub">' + esc(t('ats.score.rubricHint')) + '</span></div>'
      + '<div class="ass-tot">'
      + '<button class="btn-ghost" type="button" data-ats-score' + (loading ? ' disabled' : '') + '>'
      + esc(loading ? t('ats.score.scoringBtn') : t('ats.score.calcBtn')) + '</button>'
      + engineLine + '</div></div>'
      + loopActions + '</div>';
  }
  const orig = (comparison.original && comparison.original.match_score) || 0;
  const opt = (comparison.optimized && comparison.optimized.match_score) || 0;
  const diff = opt - orig;
  const diffText = diff > 0 ? '+' + diff : String(diff);
  const diffCls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const bOrig = (comparison.original && comparison.original.score_breakdown) || {};
  const bOpt = (comparison.optimized && comparison.optimized.score_breakdown) || {};
  const bars = scoreDims().map((d) => {
    const v0 = Number(bOrig[d.k]) || 0;
    const v1 = Number(bOpt[d.k]) || 0;
    if (v0 === 0 && v1 === 0 && d.k === 'profile_fit') {
      return '<div class="ass-row muted"><span class="ass-k">' + esc(d.label) + '</span>'
        + '<span class="ass-vals"><i>' + esc(t('ats.score.notEvaluated')) + '</i></span>'
        + '<span class="ass-track"><i style="width:0%"></i></span></div>';
    }
    const cls = v1 > v0 ? ' class="up"' : v1 < v0 ? ' class="down"' : '';
    return '<div class="ass-row"><span class="ass-k">' + esc(d.label) + '</span>'
      + '<span class="ass-vals"><i>' + v0 + '</i> → <b' + cls + '>' + v1 + '</b></span>'
      + '<span class="ass-track"><i style="width:' + Math.max(0, Math.min(100, v1)) + '%"></i></span></div>';
  }).join('');
  const changes = Array.isArray(comparison.key_changes) ? comparison.key_changes : [];
  const headLeft = isSaved
    ? '<div class="ass-status-col">'
      + '<div class="savedbar ass-saved-pill"><b>' + esc(t('ats.score.savedBadge')) + '</b>'
      + '<span>' + esc(t('ats.score.rescoredHint')) + '</span></div>'
      + '<span class="ass-sub">' + esc(t('ats.score.sameRubricSub')) + '</span></div>'
    : '<div><strong>' + esc(t('ats.score.title')) + '</strong><span>' + esc(t('ats.score.sameRubricSub')) + '</span></div>';
  return '<div class="ats-score-card' + (isSaved ? ' atsx-loop-card' : '') + '" id="atsScoreCard">'
    + '<div class="ass-head">' + headLeft
    + '<div class="ass-tot"><span>' + esc(t('ats.score.beforeLabel')) + ' <b>' + orig + '</b></span>'
    + '<span>' + esc(t('ats.score.afterLabel')) + ' <b>' + opt + '</b></span>'
    + '<em class="ass-diff ' + diffCls + '">' + esc(t('ats.score.ptsDelta', { delta: diffText })) + '</em>'
    + '<button class="btn-ghost" type="button" data-ats-score' + (loading ? ' disabled' : '') + '>'
    + esc(loading ? t('ats.score.rescoringBtn') : t('ats.score.rescoreBtn')) + '</button>' + engineLine + '</div></div>'
    + (comparison.summary ? '<p class="ass-sum">' + esc(comparison.summary) + '</p>' : '')
    + '<div class="ass-grid">' + bars + '</div>'
    + (changes.length ? '<ul class="ass-list">' + changes.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul>' : '')
    + loopActions
    + '</div>';
}

export function resumeToMarkdown(data) {
  const d = data || {};
  const lines = [];
  if (d.name) lines.push('# ' + d.name);
  const contact = d.contact || {};
  const meta = [contact.email, contact.phone, contact.location, contact.linkedin].filter(Boolean);
  if (meta.length) lines.push(meta.join(' | '));
  if (d.summary) lines.push('', '## ' + t('ats.export.mdSummary'), d.summary);
  if (Array.isArray(d.skills) && d.skills.length) lines.push('', '## ' + t('ats.export.mdSkills'), d.skills.join(', '));
  if (Array.isArray(d.experience) && d.experience.length) {
    lines.push('', '## ' + t('ats.export.mdExperience'));
    d.experience.forEach((e) => {
      lines.push('### ' + [e.title, e.company, e.location, e.period].filter(Boolean).join(' · '));
      (e.highlights || []).forEach((h) => lines.push('- ' + h));
    });
  }
  if (Array.isArray(d.projects) && d.projects.length) {
    lines.push('', '## ' + t('ats.export.mdProjects'));
    d.projects.forEach((p) => {
      lines.push('### ' + [p.name, p.role, p.period].filter(Boolean).join(' · '));
      if (p.description) lines.push(p.description);
      (p.highlights || []).forEach((h) => lines.push('- ' + h));
    });
  }
  if (Array.isArray(d.education) && d.education.length) {
    lines.push('', '## ' + t('ats.export.mdEducation'));
    d.education.forEach((e) => {
      lines.push('- ' + [e.degree, e.school, e.major, e.period, e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · '));
    });
  }
  if (Array.isArray(d.certifications) && d.certifications.length) {
    lines.push('', '## ' + t('ats.export.mdCertifications'), d.certifications.map((c) => '- ' + c).join('\n'));
  }
  return lines.join('\n').trim() + '\n';
}

/* 统一的二进制落地：导出接口返回 Blob，文件名来自 Content-Disposition。 */
export function downloadBlob(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName || t('ats.export.defaultFileBase');
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
}

export function exportAtsResume(kind, data, title) {
  const md = resumeToMarkdown(data);
  if (kind === 'md') {
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const base = String(title || t('ats.export.defaultFileBase')).replace(/[^\w\u4e00-\u9fff-]+/g, '_') || t('ats.export.defaultFileBase');
    downloadBlob(blob, base + '.md');
    toast(t('ats.export.mdDone'));
    return;
  }
  if (kind === 'copy') {
    const plain = md.replace(/^#{1,3}\s+/gm, '').replace(/^- /gm, '• ');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(plain).then(() => toast(t('ats.export.copyDone'))).catch(() => toast(t('ats.export.copyFail')));
    } else {
      toast(t('ats.export.copyUnsupported'));
    }
    return;
  }
  if (kind === 'pdf') {
    /* 不要带 noopener：按规范 window.open(..., 'noopener') 会返回 null，
       这里又是同源、自己写入的空白文档，必须拿到 win 才能 write / print。 */
    const win = window.open('', '_blank', 'width=840,height=920');
    if (!win) { toast(t('ats.export.pdfPopupBlocked')); return; }
    try { win.opener = null; } catch (e) {}
    const htmlBody = md.split('\n').map((line) => {
      if (line.startsWith('# ')) return '<h1>' + esc(line.slice(2)) + '</h1>';
      if (line.startsWith('## ')) return '<h2>' + esc(line.slice(3)) + '</h2>';
      if (line.startsWith('### ')) return '<h3>' + esc(line.slice(4)) + '</h3>';
      if (line.startsWith('- ')) return '<li>' + esc(line.slice(2)) + '</li>';
      return line ? '<p>' + esc(line) + '</p>' : '';
    }).join('');
    win.document.write('<!doctype html><html lang="' + esc(htmlLang()) + '"><head><meta charset="utf-8"><title>' + esc(title || t('ats.export.pdfTitle'))
      + '</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:740px;margin:32px auto;padding:0 24px;color:#001D21;line-height:1.6}h1{font-size:22px;margin:0 0 6px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid #d5d8d6;padding-bottom:4px;margin:18px 0 8px}h3{font-size:14px;margin:10px 0 4px}p,li{font-size:12.5px;margin:2px 0}</style></head><body>'
      + htmlBody + '</body></html>');
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch (e) {} }, 250);
  }
}

export function atsGuideHTML(hasResume, done, k) {
  const title = done ? t('ats.guide.uncachedTitle') : t('ats.guide.unavailableTitle');
  const note = done ? t('ats.guide.uncachedNote') : t('ats.guide.unavailableNote');
  return '<div class="rsec"><h4>' + esc(title) + '</h4>'
    + '<p class="dnanote">' + esc(note) + '</p>'
    + '<div class="ractions">'
    + (hasResume && done && k ? '<button class="btn-lime" data-rerun="ats" data-k="' + esc(k) + '">' + esc(t('ats.guide.rerun')) + '</button>' : '')
    + (hasResume && (!done || !k) ? '<button class="btn-lime" type="button" data-atsd-go>' + esc(t('ats.guide.reoptimize')) + '</button>' : '')
    + '<button class="btn-ghost" data-back="ats">' + esc(t('ats.nav.backDiag')) + '</button></div></div>';
}
