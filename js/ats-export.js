// ATS optimization pure helpers: apply change acceptance, same-scale score comparison UI, and resume export.
import { esc, toast } from './ui.js';

const REAL_SECTION_LABEL = {
  summary: '个人简介', skills: '技能', experience: '经历', education: '教育',
  projects: '项目', certifications: '证书', contact: '联系方式',
};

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
  push('education', '教育', edu, edu.map(() => 'plain'));
  const proj = [];
  const projRoles = [];
  (od.projects || []).forEach((p) => {
    const head = [p.name, p.role, p.period].filter(Boolean).join(' · ');
    if (head) { proj.push(head); projRoles.push('head'); }
    if (p.description) { proj.push(String(p.description)); projRoles.push('bullet'); }
    (p.highlights || []).forEach((x) => { proj.push(String(x)); projRoles.push('bullet'); });
  });
  push('projects', '项目', proj, projRoles);
  const exp = [];
  const expRoles = [];
  (od.experience || []).forEach((e) => {
    const head = [e.title, e.company, e.location, e.period].filter(Boolean).join(' — ');
    if (head) { exp.push(head); expRoles.push('head'); }
    (e.highlights || []).forEach((x) => { exp.push(String(x)); expRoles.push('bullet'); });
  });
  push('experience', '经历', exp, expRoles);
  push('skills', '技能', (od.skills || []).map(String));
  push('summary', '个人简介', [od.summary]);
  push('certifications', '证书', (od.certifications || []).map(String));
  return sections;
}

export function mapRealOptimization(data) {
  const sections = sectionsFromOriginal(data.original_data || {});
  function sectionIndex(secKey) {
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].key === secKey) return i;
    }
    sections.push({ key: secKey, h: REAL_SECTION_LABEL[secKey] || '其他', lines: [] });
    return sections.length - 1;
  }
  const changes = [];
  (data.change_items || []).forEach((item, idx) => {
    let secKey = String(item.section || '').toLowerCase();
    if (!REAL_SECTION_LABEL[secKey]) secKey = 'summary';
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
      before, after: String(item.after || ''), kind: REAL_SECTION_LABEL[secKey] || '改动',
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
    map[String(f.changeId)] = String(f.detail || '') || '引擎判定这条改动缺少原文依据';
  });
  return map;
}

/* 接口只给 before / after / evidence / jd_keywords / verification，没有改动类型字段。
   这里的「新增 / 强化 / 替换」是展示层按这些真实字段推导的，不写回服务端。 */
function hasNumber(value) {
  return /\d/.test(String(value || ''));
}

export function changeType(c) {
  if (c.add) return { key: 'add', text: '新增', issue: '缺失' };
  const strengthened = Boolean(c.evidence) || (hasNumber(c.after) && !hasNumber(c.before));
  if (strengthened) return { key: 'up', text: '强化', issue: '待强化' };
  return { key: 'replace', text: '替换', issue: '待替换' };
}

export function cvLineLeft(c, t) {
  const issue = c.label || c.title || '';
  const kind = changeType(c);
  return '<div class="cvline old">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<div class="cvtext"><span class="cvold">' + esc(t) + '</span>'
    + (issue
      ? '<span class="cvissue" title="' + esc(c.title || issue) + '"><b>⚠ ' + esc(kind.issue)
        + '</b>' + esc(issue) + '</span>'
      : '')
    + '</div></div>';
}

export function cvLineRight(c, t, on) {
  const txt = on ? c.after : (t || '（不新增这一行）');
  const tags = [];
  const kind = changeType(c);
  tags.push('<span class="cvtype ' + kind.key + '">' + kind.text + '</span>');
  if (c.title || c.label) {
    tags.push('<span class="cvkind">' + (on ? '✓ ' : '↺ ') + esc(c.title || c.label) + '</span>');
  }
  if (c.jdKeywords && c.jdKeywords.length) {
    tags.push('<span class="cvtag kw">' + (on ? '补齐关键词：' : '跳过关键词：')
      + esc(c.jdKeywords.join(' · ')) + '</span>');
  }
  if (c.flagDetail) tags.push('<span class="cvtag flag">⚠ 需复核</span>');
  const why = [];
  if (c.rationale) why.push('<span class="cvwhy">理由：' + esc(c.rationale) + '</span>');
  if (c.evidence) why.push('<span class="cvwhy">依据：' + esc(c.evidence) + '</span>');
  else if (c.flagDetail) why.push('<span class="cvwhy empty">无原文依据 · 引擎已标记，默认不勾选</span>');
  else why.push('<span class="cvwhy empty">接口未提供原文依据，采纳前请自行核对</span>');
  if (c.jdKeywords && c.jdKeywords.length) {
    why.push('<span class="cvwhy kw">对齐关键词：' + esc(c.jdKeywords.join(' · ')) + '</span>');
  }
  if (c.flagDetail) why.push('<span class="cvwhy flag">引擎校验：' + esc(c.flagDetail) + '</span>');
  return '<div class="cvline mod' + (on ? '' : ' skip') + '">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<div class="cvtext"><span class="cvnew">' + esc(txt) + '</span>'
    + (tags.length ? '<div class="cvtags">' + tags.join('') + '</div>' : '')
    + '<details class="cvmore"><summary>改动依据</summary>' + why.join('') + '</details>'
    + '</div>'
    + '<button class="cvtog' + (on ? ' on' : '') + '" type="button" data-cvh="' + c.id + '" aria-pressed="'
    + (on ? 'true' : 'false') + '">' + (on ? '已采纳' : '已跳过') + '</button>'
    + '</div>';
}

const SCORE_DIMS = [
  { k: 'ats', t: 'ATS 规范' },
  { k: 'keywords', t: '关键词命中' },
  { k: 'experience', t: '经历相关性' },
  { k: 'evidence', t: '量化证据' },
  { k: 'region', t: '地区适配' },
  { k: 'profile_fit', t: '画像契合' },
];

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

export function scoreComparisonHTML(comparison, loading, optimizationId, engine, canScore) {
  if (!optimizationId) return '';
  /* 引擎快照重评（迁移 0193）零积分；旧记录回退 LLM 评分。只在真是引擎时标注。 */
  const engineLine = engine && engine.mode === 'engine'
    ? '<em class="ass-engine">引擎重评 · 零积分</em>'
    : '';
  if (!comparison) {
    /* 评分接口读的是服务端 reviewed_content。没保存时它还是模型生成的全量版本，
       不是用户此刻逐条采纳的版本；此时给按钮会算出一个「不是当前版本」的分数。 */
    if (!canScore) {
      return '<div class="ats-score-card" id="atsScoreCard">'
        + '<div class="ass-head"><div><strong>同口径评分对比</strong>'
        + '<span>先保存当前采纳版，服务端才有同一份版本可按六维重评</span></div></div></div>';
    }
    return '<div class="ats-score-card" id="atsScoreCard">'
      + '<div class="ass-head"><div><strong>同口径评分对比</strong>'
      + '<span>用完全相同的六维标准对比「优化前原文」与「当前采纳版」</span></div>'
      + '<button class="btn-ghost" type="button" data-ats-score' + (loading ? ' disabled' : '') + '>'
      + (loading ? '评分对比中…' : '计算优化前后评分') + '</button>'
      + engineLine + '</div></div>';
  }
  const orig = (comparison.original && comparison.original.match_score) || 0;
  const opt = (comparison.optimized && comparison.optimized.match_score) || 0;
  const diff = opt - orig;
  const diffText = diff > 0 ? '+' + diff : String(diff);
  const diffCls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const bOrig = (comparison.original && comparison.original.score_breakdown) || {};
  const bOpt = (comparison.optimized && comparison.optimized.score_breakdown) || {};
  const bars = SCORE_DIMS.map((d) => {
    const v0 = Number(bOrig[d.k]) || 0;
    const v1 = Number(bOpt[d.k]) || 0;
    return '<div class="ass-row"><span class="ass-k">' + esc(d.t) + '</span>'
      + '<span class="ass-vals"><i>' + v0 + '</i> → <b>' + v1 + '</b></span>'
      + '<span class="ass-track"><i style="width:' + Math.max(0, Math.min(100, v1)) + '%"></i></span></div>';
  }).join('');
  const changes = Array.isArray(comparison.key_changes) ? comparison.key_changes : [];
  return '<div class="ats-score-card" id="atsScoreCard">'
    + '<div class="ass-head"><div><strong>同口径评分对比</strong>'
    + '<span>基于同一岗位与相同六维标尺实时重评</span></div>'
    + '<div class="ass-tot"><span>优化前 <b>' + orig + '</b></span>'
    + '<span>优化后 <b>' + opt + '</b></span>'
    + '<em class="ass-diff ' + diffCls + '">' + esc(diffText) + ' 分</em>'
    + '<button class="btn-ghost" type="button" data-ats-score' + (loading ? ' disabled' : '') + '>'
    + (loading ? '重评中…' : '重新评分') + '</button>' + engineLine + '</div></div>'
    + '<div class="ass-grid">' + bars + '</div>'
    + (comparison.summary ? '<p class="ass-sum">' + esc(comparison.summary) + '</p>' : '')
    + (changes.length ? '<ul class="ass-list">' + changes.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul>' : '')
    + '</div>';
}

export function resumeToMarkdown(data) {
  const d = data || {};
  const lines = [];
  if (d.name) lines.push('# ' + d.name);
  const contact = d.contact || {};
  const meta = [contact.email, contact.phone, contact.location, contact.linkedin].filter(Boolean);
  if (meta.length) lines.push(meta.join(' | '));
  if (d.summary) lines.push('', '## Summary', d.summary);
  if (Array.isArray(d.skills) && d.skills.length) lines.push('', '## Skills', d.skills.join(', '));
  if (Array.isArray(d.experience) && d.experience.length) {
    lines.push('', '## Experience');
    d.experience.forEach((e) => {
      lines.push('### ' + [e.title, e.company, e.location, e.period].filter(Boolean).join(' · '));
      (e.highlights || []).forEach((h) => lines.push('- ' + h));
    });
  }
  if (Array.isArray(d.projects) && d.projects.length) {
    lines.push('', '## Projects');
    d.projects.forEach((p) => {
      lines.push('### ' + [p.name, p.role, p.period].filter(Boolean).join(' · '));
      if (p.description) lines.push(p.description);
      (p.highlights || []).forEach((h) => lines.push('- ' + h));
    });
  }
  if (Array.isArray(d.education) && d.education.length) {
    lines.push('', '## Education');
    d.education.forEach((e) => {
      lines.push('- ' + [e.degree, e.school, e.major, e.period, e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · '));
    });
  }
  if (Array.isArray(d.certifications) && d.certifications.length) {
    lines.push('', '## Certifications', d.certifications.map((c) => '- ' + c).join('\n'));
  }
  return lines.join('\n').trim() + '\n';
}

/* 统一的二进制落地：导出接口返回 Blob，文件名来自 Content-Disposition。 */
export function downloadBlob(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName || 'ats-resume';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
}

export function exportAtsResume(kind, data, title) {
  const md = resumeToMarkdown(data);
  if (kind === 'md') {
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(blob, (String(title || 'resume-ats').replace(/[^\w\u4e00-\u9fff-]+/g, '_') || 'resume-ats') + '.md');
    toast('已导出 Markdown 简历');
    return;
  }
  if (kind === 'copy') {
    const plain = md.replace(/^#{1,3}\s+/gm, '').replace(/^- /gm, '• ');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(plain).then(() => toast('已复制优化版简历纯文本')).catch(() => toast('复制失败'));
    } else {
      toast('当前浏览器不支持自动复制');
    }
    return;
  }
  if (kind === 'pdf') {
    /* 不要带 noopener：按规范 window.open(..., 'noopener') 会返回 null，
       这里又是同源、自己写入的空白文档，必须拿到 win 才能 write / print。 */
    const win = window.open('', '_blank', 'width=840,height=920');
    if (!win) { toast('请允许弹窗后再导出 PDF'); return; }
    try { win.opener = null; } catch (e) {}
    const htmlBody = md.split('\n').map((line) => {
      if (line.startsWith('# ')) return '<h1>' + esc(line.slice(2)) + '</h1>';
      if (line.startsWith('## ')) return '<h2>' + esc(line.slice(3)) + '</h2>';
      if (line.startsWith('### ')) return '<h3>' + esc(line.slice(4)) + '</h3>';
      if (line.startsWith('- ')) return '<li>' + esc(line.slice(2)) + '</li>';
      return line ? '<p>' + esc(line) + '</p>' : '';
    }).join('');
    win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title || 'ATS Resume')
      + '</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:740px;margin:32px auto;padding:0 24px;color:#001D21;line-height:1.6}h1{font-size:22px;margin:0 0 6px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid #d5d8d6;padding-bottom:4px;margin:18px 0 8px}h3{font-size:14px;margin:10px 0 4px}p,li{font-size:12.5px;margin:2px 0}</style></head><body>'
      + htmlBody + '</body></html>');
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch (e) {} }, 250);
  }
}

export function atsGuideHTML(hasResume, done, k) {
  const title = !hasResume ? '先上传并确认一份简历，再做 ATS 优化'
    : done ? '这份记录暂未缓存在本机' : '暂时不能开始 ATS 优化';
  const note = !hasResume
    ? 'ATS 优化需要一份已确认求职画像的简历：支持从收藏/投递选岗、搜索站内 JD 或手动粘贴外部 JD。'
    : done
      ? '请从上方「服务端优化历史」点击对应版本恢复完整左右对照，或点击下方重跑一次。'
      : '优化接口暂时不可用，稍后重试；你可以切换其他岗位或粘贴完整 JD。';
  return '<div class="rsec"><h4>' + title + '</h4>'
    + '<p class="dnanote">' + note + '</p>'
    + '<div class="ractions">'
    + (hasResume ? '' : '<button class="btn-lime" data-go="resume">去简历页</button>')
    + (hasResume && done && k ? '<button class="btn-lime" data-rerun="ats" data-k="' + esc(k) + '">重跑一次</button>' : '')
    + '<button class="btn-ghost" data-back="ats">返回列表</button></div></div>';
}
