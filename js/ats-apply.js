// Bidirectional section-isolated resume diff application (supports full-rewrite revert & history re-acceptance).

function parseResumeCandidate(raw) {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return Object.keys(raw).length ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (e) {
      const s = trimmed.indexOf('{');
      const end = trimmed.lastIndexOf('}');
      if (s >= 0 && end > s) {
        try {
          const parsed = JSON.parse(trimmed.slice(s, end + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch (err) {}
      }
    }
  }
  return null;
}

function cleanStr(v) {
  return v == null ? '' : String(v);
}

function cleanStrArr(arr) {
  return Array.isArray(arr) ? arr.map((x) => (x == null ? '' : String(x))).filter(Boolean) : [];
}

export function coerceResumeData(primary, fallback) {
  const picked = parseResumeCandidate(primary) || parseResumeCandidate(fallback);
  if (!picked) {
    return {
      name: '',
      contact: { email: '', phone: '', location: '', linkedin: '' },
      summary: '',
      skills: [],
      experience: [],
      education: [],
      projects: [],
      certifications: [],
    };
  }
  const cloned = JSON.parse(JSON.stringify(picked));
  delete cloned.change_items;
  const c = cloned.contact && typeof cloned.contact === 'object' && !Array.isArray(cloned.contact) ? cloned.contact : {};
  const out = {
    name: cleanStr(cloned.name),
    contact: {
      email: cleanStr(c.email),
      phone: cleanStr(c.phone),
      location: cleanStr(c.location),
      linkedin: cleanStr(c.linkedin),
    },
    summary: cleanStr(cloned.summary),
    skills: cleanStrArr(cloned.skills),
    experience: Array.isArray(cloned.experience)
      ? cloned.experience.filter((e) => e && typeof e === 'object').map((e) => ({
        title: cleanStr(e.title),
        company: cleanStr(e.company),
        location: cleanStr(e.location),
        period: cleanStr(e.period),
        highlights: cleanStrArr(e.highlights),
      }))
      : [],
    education: Array.isArray(cloned.education)
      ? cloned.education.filter((e) => e && typeof e === 'object').map((e) => {
        const edu = { degree: cleanStr(e.degree), school: cleanStr(e.school), major: cleanStr(e.major), period: cleanStr(e.period), gpa: cleanStr(e.gpa) };
        if (cleanStr(e.location)) edu.location = cleanStr(e.location);
        if (Array.isArray(e.details) && e.details.length) edu.details = cleanStrArr(e.details);
        return edu;
      })
      : [],
    projects: Array.isArray(cloned.projects)
      ? cloned.projects.filter((p) => p && typeof p === 'object').map((p) => ({
        name: cleanStr(p.name),
        role: cleanStr(p.role),
        period: cleanStr(p.period),
        description: cleanStr(p.description),
        highlights: cleanStrArr(p.highlights),
      }))
      : [],
    certifications: cleanStrArr(cloned.certifications),
  };
  if (cleanStr(c.github)) out.contact.github = cleanStr(c.github);
  if (cleanStr(c.website)) out.contact.website = cleanStr(c.website);
  if (cloned.language === 'en' || cloned.language === 'zh') out.language = cloned.language;
  if (typeof cloned.has_original_summary === 'boolean') out.has_original_summary = cloned.has_original_summary;
  if (Array.isArray(cloned.section_order) && cloned.section_order.length) out.section_order = cleanStrArr(cloned.section_order);
  if (cloned.section_titles && typeof cloned.section_titles === 'object' && !Array.isArray(cloned.section_titles)) out.section_titles = cloned.section_titles;
  if (Array.isArray(cloned.skill_groups) && cloned.skill_groups.length) out.skill_groups = cloned.skill_groups;
  if (Array.isArray(cloned.custom_sections) && cloned.custom_sections.length) out.custom_sections = cloned.custom_sections;
  return out;
}

function stripBullet(s) {
  return String(s || '').trim().replace(/^[-•*]\s*/, '').trim();
}

function splitSkillList(text) {
  const s = String(text || '');
  const out = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') { depth++; buf += ch; continue; }
    if ((ch === ')' || ch === '）' || ch === ']' || ch === '】') && depth > 0) { depth--; buf += ch; continue; }
    if (depth === 0 && /[,;，；、·|]/.test(ch)) {
      const part = buf.trim();
      if (part) out.push(part);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) out.push(tail);
  return out;
}

function splitLines(text) {
  return String(text || '')
    .replace(/\b(U\.S|Inc|Ltd|Corp|Co|Dr|Mr|Ms|Jr|Sr|Ph\.D|M\.S|B\.S|B\.A|e\.g|i\.e|vs)\.,\s+/gi, '$1.\u0000 ')
    .replace(/([.!?]),\s+(?=[A-Z0-9\u4e00-\u9fff])/g, '$1\n')
    .replace(/\u0000/g, ',')
    .replace(/([。！？])[,，]\s*/g, '$1\n')
    .split(/\r?\n+/)
    .map(stripBullet)
    .filter(Boolean);
}

function textMatches(haystack, needle) {
  if (typeof haystack !== 'string') return false;
  const h = haystack.trim();
  const n = String(needle || '').trim();
  if (!h || !n) return false;
  const hs = stripBullet(h);
  const ns = stripBullet(n);
  return h === n || hs === ns || h.indexOf(n) > -1 || (ns.length > 0 && hs.indexOf(ns) > -1);
}

function replaceOnce(value, fromRaw, toRaw) {
  if (typeof value !== 'string') return { text: value, hit: false };
  const from = String(fromRaw || '').trim();
  if (!from) return { text: value, hit: false };
  const to = String(toRaw || '').trim();
  const trimmed = value.trim();
  const strippedFrom = stripBullet(from);
  if (trimmed === from || (strippedFrom && stripBullet(trimmed) === strippedFrom)) {
    return { text: to, hit: true };
  }
  if (value.indexOf(from) > -1) {
    return { text: value.replace(from, to), hit: true };
  }
  if (strippedFrom && value.indexOf(strippedFrom) > -1) {
    return { text: value.replace(strippedFrom, to), hit: true };
  }
  return { text: value, hit: false };
}

function arrayHasAfter(arr, afterRaw) {
  if (!Array.isArray(arr) || !afterRaw) return false;
  if (arr.some((line) => textMatches(line, afterRaw))) return true;
  const parts = splitLines(afterRaw);
  return parts.length > 1 && parts.every((p) => arr.some((line) => textMatches(line, p)));
}

function revertInLines(arr, beforeRaw, afterRaw) {
  if (!Array.isArray(arr) || !afterRaw) return { lines: arr, hit: false };
  const next = arr.slice();
  const before = stripBullet(beforeRaw);
  for (let i = 0; i < next.length; i++) {
    const r = replaceOnce(next[i], afterRaw, before);
    if (r.hit) {
      if (r.text.trim()) next[i] = r.text.trim();
      else next.splice(i, 1);
      return { lines: next, hit: true };
    }
  }
  const parts = splitLines(afterRaw);
  if (parts.length > 1) {
    const hitIdx = [];
    parts.forEach((p) => {
      const idx = next.findIndex((line, li) => hitIdx.indexOf(li) < 0 && textMatches(line, p));
      if (idx > -1) hitIdx.push(idx);
    });
    if (hitIdx.length) {
      hitIdx.sort((a, b) => a - b);
      const first = hitIdx[0];
      for (let k = hitIdx.length - 1; k >= 0; k--) next.splice(hitIdx[k], 1);
      if (before) next.splice(first, 0, before);
      return { lines: next, hit: true };
    }
  }
  return { lines: arr, hit: false };
}

function forwardInLines(arr, beforeRaw, afterRaw) {
  const list = Array.isArray(arr) ? arr.slice() : [];
  const afterParts = splitLines(afterRaw);
  if (!afterParts.length || arrayHasAfter(list, afterRaw)) return { lines: list, hit: false };
  const before = String(beforeRaw || '').trim();
  if (before) {
    for (let i = 0; i < list.length; i++) {
      if (textMatches(list[i], before)) {
        if (afterParts.length > 1 && stripBullet(list[i]) === stripBullet(before)) {
          list.splice(i, 1, ...afterParts);
        } else {
          const r = replaceOnce(list[i], before, stripBullet(afterRaw));
          list[i] = r.hit ? r.text.trim() : stripBullet(afterRaw);
        }
        return { lines: list.filter(Boolean), hit: true };
      }
    }
    return { lines: list, hit: false };
  }
  afterParts.forEach((p) => list.push(p));
  return { lines: list, hit: true };
}

function applySkillsChange(out, c, isAccepted, orig) {
  const cur = Array.isArray(out.skills) ? out.skills.map(String) : [];
  const afterSkills = splitSkillList(c.after);
  const beforeSkills = splitSkillList(c.before);
  const origSkills = Array.isArray(orig && orig.skills) ? orig.skills.map(String) : [];
  const origSet = new Set(origSkills.map((x) => x.trim().toLowerCase()).filter(Boolean));
  if (!isAccepted) {
    if (!c.after) return;
    const next = [];
    let replaced = false;
    cur.forEach((skill) => {
      const s = String(skill).trim();
      if (!s) return;
      if (afterSkills.indexOf(s) > -1 || s === c.after) {
        if (beforeSkills.indexOf(s) > -1 || origSet.has(s.toLowerCase())) {
          if (next.indexOf(s) < 0) next.push(s);
        } else if (!replaced) {
          beforeSkills.forEach((b) => { if (next.indexOf(b) < 0) next.push(b); });
          replaced = true;
        }
        return;
      }
      if (s.indexOf(c.after) > -1) {
        splitSkillList(s.replace(c.after, c.before || '')).forEach((x) => { if (next.indexOf(x) < 0) next.push(x); });
        replaced = true;
        return;
      }
      if (next.indexOf(s) < 0) next.push(s);
    });
    beforeSkills.forEach((b) => {
      if ((replaced || origSet.has(b.toLowerCase())) && next.indexOf(b) < 0) next.push(b);
    });
    out.skills = next;
    return;
  }
  if (!afterSkills.length) return;
  const allPresent = afterSkills.every((a) => cur.some((s) => s.toLowerCase() === a.toLowerCase()));
  if (allPresent) return;
  const next = [];
  let inserted = false;
  cur.forEach((skill) => {
    const s = String(skill).trim();
    if (!s) return;
    if (beforeSkills.indexOf(s) > -1 && afterSkills.indexOf(s) < 0) {
      if (!inserted) {
        afterSkills.forEach((a) => { if (next.indexOf(a) < 0) next.push(a); });
        inserted = true;
      }
      return;
    }
    if (next.indexOf(s) < 0) next.push(s);
  });
  if (!inserted) {
    afterSkills.forEach((a) => { if (next.indexOf(a) < 0) next.push(a); });
  }
  out.skills = next;
}

function sectionHasAfter(entries, fields, c) {
  return (entries || []).some((entry) => {
    if (!entry) return false;
    for (let i = 0; i < fields.length; i++) {
      if (textMatches(entry[fields[i]], c.after)) return true;
    }
    return arrayHasAfter(entry.highlights, c.after);
  });
}

function applyEntrySection(entries, fields, hasHighlights, c, isAccepted) {
  if (!Array.isArray(entries) || !c.after) return;
  if (!isAccepted) {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry) continue;
      for (let f = 0; f < fields.length; f++) {
        const key = fields[f];
        const r = replaceOnce(entry[key], c.after, c.before);
        if (r.hit) { entry[key] = r.text; return; }
      }
      if (hasHighlights && Array.isArray(entry.highlights)) {
        const hr = revertInLines(entry.highlights, c.before, c.after);
        if (hr.hit) { entry.highlights = hr.lines; return; }
      }
    }
    return;
  }
  if (sectionHasAfter(entries, fields, c)) return;
  if (c.before) {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry) continue;
      for (let f = 0; f < fields.length; f++) {
        const key = fields[f];
        const r = replaceOnce(entry[key], c.before, c.after);
        if (r.hit) { entry[key] = r.text; return; }
      }
      if (hasHighlights) {
        const hr = forwardInLines(entry.highlights || [], c.before, c.after);
        if (hr.hit) { entry.highlights = hr.lines; return; }
      }
    }
    return;
  }
  if (hasHighlights && entries[0]) {
    const hr = forwardInLines(entries[0].highlights || [], '', c.after);
    if (hr.hit) entries[0].highlights = hr.lines;
  }
}

export function applyAcceptedResume(data, changes, acc, originalData) {
  const out = coerceResumeData(data, originalData);
  const orig = coerceResumeData(originalData, null);
  if (!out.language && orig.language) out.language = orig.language;
  if (out.has_original_summary === undefined && orig.has_original_summary !== undefined) out.has_original_summary = orig.has_original_summary;
  if (!out.section_order && orig.section_order) out.section_order = orig.section_order;
  if (!out.section_titles && orig.section_titles) out.section_titles = orig.section_titles;
  if (!out.skill_groups && orig.skill_groups) out.skill_groups = orig.skill_groups;
  if (!out.custom_sections && orig.custom_sections) out.custom_sections = orig.custom_sections;
  const list = Array.isArray(changes) ? changes : [];
  const accepted = acc || {};
  list.forEach((c) => {
    if (!c) return;
    const on = Boolean(accepted[c.id]);
    const sec = String(c.section || 'summary').toLowerCase();
    if (sec === 'skills') {
      applySkillsChange(out, c, on, orig);
      return;
    }
    if (sec === 'summary') {
      if (!on) {
        const r = replaceOnce(out.summary || '', c.after, c.before);
        if (r.hit) out.summary = r.text;
        else if (!c.before && textMatches(out.summary || '', c.after)) out.summary = '';
      } else if (c.after && !textMatches(out.summary || '', c.after)) {
        if (c.before && out.summary) {
          const r = replaceOnce(out.summary, c.before, c.after);
          out.summary = r.hit ? r.text : c.after;
        } else if (!out.summary || !String(out.summary).trim()) {
          out.summary = c.after;
        }
      }
      return;
    }
    if (sec === 'contact') {
      const contact = out.contact && typeof out.contact === 'object' ? out.contact : {};
      const keys = ['email', 'phone', 'location', 'linkedin'];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const r = !on
          ? replaceOnce(contact[k], c.after, c.before || (orig.contact && orig.contact[k]) || '')
          : (!textMatches(contact[k], c.after) ? replaceOnce(contact[k], c.before, c.after) : { hit: false });
        if (r.hit) { contact[k] = r.text; out.contact = contact; break; }
      }
      return;
    }
    if (sec === 'experience') {
      applyEntrySection(out.experience, ['title', 'company', 'location'], true, c, on);
    } else if (sec === 'projects') {
      applyEntrySection(out.projects, ['name', 'role', 'description'], true, c, on);
    } else if (sec === 'education') {
      applyEntrySection(out.education, ['school', 'degree', 'major'], false, c, on);
    } else if (sec === 'certifications') {
      if (!on) {
        const r = revertInLines(out.certifications || [], c.before, c.after);
        if (r.hit) out.certifications = r.lines;
      } else {
        const r = forwardInLines(out.certifications || [], c.before, c.after);
        if (r.hit) out.certifications = r.lines;
      }
    }
  });
  return out;
}
