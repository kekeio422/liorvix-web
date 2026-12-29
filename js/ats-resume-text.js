// Language-pure, structure-preserving resume text/Markdown/print-HTML & server file export helpers (≤400 lines).
import { esc, toast } from './ui.js';
import { t } from './i18n-mod.js';

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g;
const LATIN_RE = /[A-Za-z]/g;
const DEFAULT_ORDER = ['summary', 'education', 'experience', 'projects', 'skills', 'certifications'];

const EN_HEADINGS = {
  summary: 'Summary',
  education: 'Education',
  experience: 'Experience',
  projects: 'Projects',
  skills: 'Skills',
  certifications: 'Certifications',
};

const ZH_HEADINGS = {
  summary: '个人简介',
  education: '教育背景',
  experience: '工作与实习经历',
  projects: '项目经历',
  skills: '专业技能',
  certifications: '证书资质',
};

function tidy(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function arr(v) {
  return Array.isArray(v) ? v.map((x) => tidy(String(x ?? ''))).filter(Boolean) : [];
}

/** Detect the resume's own language (`en` vs `zh`) from its content, NEVER from the UI locale. */
export function detectResumeLang(data) {
  const d = data || {};
  if (d.language === 'en' || d.language === 'zh') return d.language;
  const parts = [d.name, d.summary, ...(arr(d.skills))];
  (d.experience || []).forEach((e) => { if (e) parts.push(e.title, e.company, ...(arr(e.highlights))); });
  (d.projects || []).forEach((p) => { if (p) parts.push(p.name, p.description, ...(arr(p.highlights))); });
  (d.education || []).forEach((e) => { if (e) parts.push(e.school, e.degree, e.major); });
  (d.custom_sections || []).forEach((s) => { if (s) parts.push(s.title, ...(arr(s.items))); });
  const sample = parts.filter(Boolean).join(' ');
  const cjk = (sample.match(CJK_RE) || []).length;
  const lat = (sample.match(LATIN_RE) || []).length;
  if (cjk >= 8 && cjk * 3 >= lat) return 'zh';
  if (lat >= 20) return 'en';
  return cjk > lat ? 'zh' : 'en';
}

export function customSectionByKey(data, key) {
  const secs = (data && Array.isArray(data.custom_sections)) ? data.custom_sections : [];
  return secs.find((s, idx) => s && (tidy(s.id) || ('custom:' + idx)) === key) || null;
}

export function resumeSectionHeading(data, key, lang) {
  const l = lang || detectResumeLang(data);
  if (key.startsWith('custom:')) {
    const sec = customSectionByKey(data, key);
    const raw = tidy(sec && sec.title) || tidy(data && data.section_titles && data.section_titles[key]);
    if (raw && (l === 'zh' || !CJK_RE.test(raw))) return raw;
    return l === 'zh' ? '其他经历' : 'Additional';
  }
  const orig = tidy(data && data.section_titles && data.section_titles[key]);
  if (orig && (l === 'zh' || !CJK_RE.test(orig))) return orig;
  return (l === 'zh' ? ZH_HEADINGS[key] : EN_HEADINGS[key]) || key;
}

export function orderedResumeSections(data) {
  const d = data || {};
  const present = new Set();
  if (d.has_original_summary !== false && tidy(d.summary)) present.add('summary');
  if (Array.isArray(d.education) && d.education.length) present.add('education');
  if (Array.isArray(d.experience) && d.experience.length) present.add('experience');
  if (Array.isArray(d.projects) && d.projects.length) present.add('projects');
  const hasGroups = Array.isArray(d.skill_groups) && d.skill_groups.some((g) => g && arr(g.items).length);
  if (hasGroups || arr(d.skills).length) present.add('skills');
  if (arr(d.certifications).length) present.add('certifications');

  const customIds = [];
  (Array.isArray(d.custom_sections) ? d.custom_sections : []).forEach((s, idx) => {
    if (!s) return;
    const id = tidy(s.id) || ('custom:' + idx);
    const hasBody = arr(s.items).length > 0
      || (Array.isArray(s.entries) && s.entries.some((e) => e && (tidy(e.heading) || arr(e.bullets).length)));
    if (hasBody) { present.add(id); customIds.push(id); }
  });

  const out = [];
  const seen = new Set();
  (Array.isArray(d.section_order) ? d.section_order : []).forEach((k) => {
    if (present.has(k) && !seen.has(k)) { out.push(k); seen.add(k); }
  });
  [...DEFAULT_ORDER, ...customIds].forEach((k) => {
    if (present.has(k) && !seen.has(k)) { out.push(k); seen.add(k); }
  });
  return out;
}

function contactMeta(data) {
  const c = (data && data.contact) || {};
  return [c.email, c.phone, c.location, c.linkedin, c.github, c.website].map(tidy).filter(Boolean);
}

/** Render Markdown strictly in the resume's own language and original section order. */
export function formatResumeMarkdown(data) {
  const d = data || {};
  const lang = detectResumeLang(d);
  const lines = [];
  if (tidy(d.name)) lines.push('# ' + tidy(d.name));
  const meta = contactMeta(d);
  if (meta.length) lines.push(meta.join(' | '));

  orderedResumeSections(d).forEach((key) => {
    const title = resumeSectionHeading(d, key, lang);
    if (key === 'summary') {
      lines.push('', '## ' + title, tidy(d.summary));
    } else if (key === 'skills') {
      lines.push('', '## ' + title);
      const groups = (Array.isArray(d.skill_groups) ? d.skill_groups : []).filter((g) => g && arr(g.items).length);
      if (groups.length) {
        groups.forEach((g) => {
          const cat = tidy(g.category);
          lines.push(cat ? ('- **' + cat + '**: ' + arr(g.items).join(', ')) : ('- ' + arr(g.items).join(', ')));
        });
      } else {
        lines.push(arr(d.skills).join(', '));
      }
    } else if (key === 'experience') {
      lines.push('', '## ' + title);
      (d.experience || []).forEach((e) => {
        if (!e) return;
        lines.push('### ' + [e.title, e.company, e.location, e.period].map(tidy).filter(Boolean).join(' · '));
        arr(e.highlights).forEach((h) => lines.push('- ' + h));
      });
    } else if (key === 'projects') {
      lines.push('', '## ' + title);
      (d.projects || []).forEach((p) => {
        if (!p) return;
        lines.push('### ' + [p.name, p.role, p.period].map(tidy).filter(Boolean).join(' · '));
        if (tidy(p.description)) lines.push(tidy(p.description));
        arr(p.highlights).forEach((h) => lines.push('- ' + h));
      });
    } else if (key === 'education') {
      lines.push('', '## ' + title);
      (d.education || []).forEach((e) => {
        if (!e) return;
        const gpa = tidy(e.gpa);
        lines.push('- ' + [e.school, e.degree, e.major, e.location, e.period, gpa ? 'GPA ' + gpa : ''].map(tidy).filter(Boolean).join(' · '));
        arr(e.details).forEach((dt) => lines.push('  - ' + dt));
      });
    } else if (key === 'certifications') {
      lines.push('', '## ' + title, ...arr(d.certifications).map((c) => '- ' + c));
    } else if (key.startsWith('custom:')) {
      const sec = customSectionByKey(d, key);
      if (!sec) return;
      lines.push('', '## ' + title);
      arr(sec.items).forEach((it) => lines.push('- ' + it));
      (sec.entries || []).forEach((en) => {
        if (!en) return;
        const head = [en.heading, en.subheading, en.location, en.period].map(tidy).filter(Boolean).join(' · ');
        if (head) lines.push('### ' + head);
        arr(en.bullets).forEach((b) => lines.push('- ' + b));
      });
    }
  });
  return lines.join('\n').trim() + '\n';
}

export function formatResumePlainText(data) {
  return formatResumeMarkdown(data)
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^- /gm, '• ')
    .replace(/^  - /gm, '  • ');
}

function splitRowHTML(leftMain, leftSub, rightTxt) {
  const left = '<strong>' + esc(leftMain) + '</strong>'
    + (leftSub ? ' <span class="sub">— ' + esc(leftSub) + '</span>' : '');
  return '<div class="row"><div class="rl">' + left + '</div>'
    + (rightTxt ? '<div class="rr">' + esc(rightTxt) + '</div>' : '') + '</div>';
}

function bulletsHTML(items) {
  const clean = arr(items);
  return clean.length ? '<ul>' + clean.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul>' : '';
}

/** Clean single-column print fallback HTML in the resume's own language (proper <ul>, @page margins). */
export function buildResumePrintHTML(data, title) {
  const d = data || {};
  const lang = detectResumeLang(d);
  const docLang = lang === 'zh' ? 'zh-CN' : 'en';
  const docTitle = tidy(title) || tidy(d.name) || (lang === 'zh' ? 'ATS优化简历' : 'ATS Resume');
  const meta = contactMeta(d);
  let body = '';
  if (tidy(d.name)) body += '<h1>' + esc(tidy(d.name)) + '</h1>';
  if (meta.length) body += '<div class="meta">' + esc(meta.join('  |  ')) + '</div>';

  orderedResumeSections(d).forEach((key) => {
    const heading = resumeSectionHeading(d, key, lang);
    body += '<h2>' + esc(lang === 'en' ? heading.toUpperCase() : heading) + '</h2>';
    if (key === 'summary') {
      body += '<p>' + esc(tidy(d.summary)) + '</p>';
    } else if (key === 'skills') {
      const groups = (Array.isArray(d.skill_groups) ? d.skill_groups : []).filter((g) => g && arr(g.items).length);
      if (groups.length) {
        groups.forEach((g) => {
          const cat = tidy(g.category);
          body += '<p>' + (cat ? '<strong>' + esc(cat) + (lang === 'zh' ? '：' : ': ') + '</strong>' : '')
            + esc(arr(g.items).join(', ')) + '</p>';
        });
      } else {
        body += '<p>' + esc(arr(d.skills).join(', ')) + '</p>';
      }
    } else if (key === 'experience') {
      (d.experience || []).forEach((e) => {
        if (!e) return;
        const co = tidy(e.company);
        const role = tidy(e.title);
        const rightMeta = [e.location, e.period].map(tidy).filter(Boolean).join('  |  ');
        body += '<div class="entry">' + splitRowHTML(co || role, co ? role : '', rightMeta) + bulletsHTML(e.highlights) + '</div>';
      });
    } else if (key === 'projects') {
      (d.projects || []).forEach((p) => {
        if (!p) return;
        body += '<div class="entry">' + splitRowHTML(tidy(p.name), tidy(p.role), tidy(p.period));
        if (tidy(p.description)) body += '<div class="subline">' + esc(tidy(p.description)) + '</div>';
        body += bulletsHTML(p.highlights) + '</div>';
      });
    } else if (key === 'education') {
      (d.education || []).forEach((e) => {
        if (!e) return;
        const deg = [e.degree, e.major].map(tidy).filter(Boolean).join(lang === 'zh' ? ' · ' : ' in ');
        const sub = [deg, tidy(e.gpa) ? 'GPA: ' + tidy(e.gpa) : ''].filter(Boolean).join('  |  ');
        const rightMeta = [e.location, e.period].map(tidy).filter(Boolean).join('  |  ');
        body += '<div class="entry">' + splitRowHTML(tidy(e.school) || deg, '', rightMeta);
        if (tidy(e.school) && sub) body += '<div class="subline">' + esc(sub) + '</div>';
        arr(e.details).forEach((dt) => { body += '<p class="detail">' + esc(dt) + '</p>'; });
        body += '</div>';
      });
    } else if (key === 'certifications') {
      body += bulletsHTML(d.certifications);
    } else if (key.startsWith('custom:')) {
      const sec = customSectionByKey(d, key);
      if (!sec) return;
      body += bulletsHTML(sec.items);
      (sec.entries || []).forEach((en) => {
        if (!en) return;
        const rightMeta = [en.location, en.period].map(tidy).filter(Boolean).join('  |  ');
        body += '<div class="entry">' + splitRowHTML(tidy(en.heading), tidy(en.subheading), rightMeta)
          + bulletsHTML(en.bullets) + '</div>';
      });
    }
  });

  const font = lang === 'zh'
    ? '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif'
    : 'Calibri,"Segoe UI",Arial,Helvetica,sans-serif';
  return '<!doctype html><html lang="' + docLang + '"><head><meta charset="utf-8"><title>' + esc(docTitle)
    + '</title><style>@page{size:letter;margin:0.42in 0.48in}*{box-sizing:border-box}body{font-family:' + font
    + ';max-width:740px;margin:0 auto;padding:4px 10px;color:#111827;font-size:9.3pt;line-height:1.28}'
    + 'h1{text-align:center;font-size:15.5pt;margin:0 0 3px;letter-spacing:.01em}'
    + '.meta{text-align:center;font-size:8.6pt;color:#4B5563;margin:0 0 7px}'
    + 'h2{font-size:9.6pt;letter-spacing:.05em;border-bottom:1px solid #1F2937;padding-bottom:1.5px;margin:8px 0 4px;break-after:avoid;page-break-after:avoid}'
    + '.entry{margin:0 0 4px}.row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;break-after:avoid;page-break-after:avoid}'
    + '.rl .sub{font-style:italic;font-weight:400}.rr{font-size:8.6pt;color:#4B5563;white-space:nowrap}'
    + '.subline{font-size:8.6pt;color:#4B5563;font-style:italic;margin:1px 0 1.5px}.detail{font-size:8.6pt;color:#4B5563;margin:1px 0}'
    + 'p{margin:1.5px 0}ul{margin:1.5px 0 3px;padding-left:15px}li{margin:1px 0}</style></head><body>'
    + body + '</body></html>';
}

export function buildCleanExportTitle(company, position, resumeName, fallbackTitle) {
  const customPlaceholder = t('ats.common.customTarget');
  const rolePlaceholder = t('ats.common.targetRole');
  const co = tidy(company) && tidy(company) !== customPlaceholder ? tidy(company) : '';
  const pos = tidy(position) && tidy(position) !== rolePlaceholder ? tidy(position) : '';
  const base = [co, pos].filter(Boolean).join('-');
  return base || tidy(resumeName) || fallbackTitle || 'ATS-Resume';
}

/** Download server-rendered `.docx` (in-place or template) or text-layer `.pdf`, with graceful fallback. */
export function exportServerResumeFile(kind, opts, downloadFn, fallbackFn) {
  const o = opts || {};
  const ext = kind === 'pdf' ? 'pdf' : 'docx';
  if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') {
    if (typeof fallbackFn === 'function') { fallbackFn(); return Promise.resolve(false); }
    toast(t('ats.toast.exportUnavailable'));
    return Promise.resolve(false);
  }
  return window.LXR.exportOptimization({
    optimizationId: o.optimizationId || undefined,
    format: ext,
    resumeData: o.resumeData,
    fileName: o.fileName,
  }).then((res) => {
    if (!res || !res.blob) {
      if (kind === 'pdf' && typeof fallbackFn === 'function') { fallbackFn(); return false; }
      toast(t('ats.toast.exportNoFile'));
      return false;
    }
    downloadFn(res.blob, res.fileName || ((o.fileName || 'resume-ats') + '.' + ext));
    const doneMsg = o.doneToast || t(kind === 'pdf' ? 'ats.toast.exportPdfDone' : 'ats.toast.exportDocxDone');
    toast(doneMsg, { tone: 'ok' });
    return true;
  }).catch((error) => {
    if (kind === 'pdf' && typeof fallbackFn === 'function') {
      fallbackFn();
      return false;
    }
    toast((error && (error.serverMessage || error.message)) || t('ats.toast.exportFailed'), { tone: 'err' });
    return false;
  });
}
