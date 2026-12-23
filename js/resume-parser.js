// Client-side resume text extraction and field parser (PDF FlateDecode/ASCII85, DOCX XML, TXT).
import { t, fmtDate } from './i18n-mod.js';

const SKILL_DICT = [
  ['C#', /\bC#/], ['C++', /\bC\+\+/], ['Java', /\bJava\b(?!Script)/], ['Python', /\bPython\b/],
  ['JavaScript', /\bJava\s?Script\b/i], ['TypeScript', /\bType\s?Script\b/i], ['Go', /\bGolang\b|\bGo\b(?=\s*[,/.])/], ['Rust', /\bRust\b/],
  ['Scala', /\bScala\b/], ['Kotlin', /\bKotlin\b/], ['Swift', /\bSwift\b/], ['SQL', /\bSQL\b/],
  ['React', /\bReact(?:\.js)?\b/], ['Node.js', /\bNode(?:\.js|JS)\b/], ['Redis', /\bRedis\b/], ['Kafka', /\bKafka\b/],
  ['Docker', /\bDocker\b/], ['Kubernetes', /\bKubernetes\b|\bK8s\b/], ['AWS', /\bAWS\b|Amazon Web Services/],
  ['GCP', /\bGCP\b|Google Cloud/], ['Azure', /\bAzure\b/], ['Terraform', /\bTerraform\b/], ['Spark', /\bSpark\b/],
  ['PyTorch', /\bPyTorch\b/], ['TensorFlow', /\bTensorFlow\b/], ['ML', /\bmachine learning\b|\bML\b/], ['Git', /\bGit(?:Hub)?\b/],
  ['Pandas', /\bPandas\b/], ['NumPy', /\bNumPy\b/], ['Scikit-learn', /Scikit-?learn/], ['MySQL', /\bMySQL\b/],
  ['PostgreSQL', /\bPostgre\s?SQL|\bPostgres\b/], ['MongoDB', /\bMongoDB\b/], ['Vue', /\bVue(?:\.js)?\b/],
  ['Django', /\bDjango\b/], ['Flask', /\bFlask\b/], ['Spring', /\bSpring(?: Boot)?\b/], ['Airflow', /\bAirflow\b/],
  ['Three.js', /Three\.js/], ['GraphQL', /\bGraphQL\b/], ['gRPC', /\bgRPC\b/],
];

const ROLE_DICT = [
  ['Frontend Engineer', /front[\s-]?end\s*(?:engineer|developer|intern|specialist)|web\s*(?:front|ui)\s*(?:engineer|developer|intern)/i],
  ['Data Engineer', /data\s*(?:engineer|scientist|analyst)/i],
  ['ML Engineer', /(?:machine\s*learning|deep\s*learning|ml)\s*(?:engineer|scientist)|machine\s*learning\b/i],
  ['Backend Engineer', /back[\s-]?end\s*(?:engineer|developer)/i],
  ['Platform Engineer', /(?:platform|infrastructure|dev\s*ops|site\s*reliability)\s*(?:engineer|developer)/i],
  ['Software Engineer', /software\s*(?:engineer|developer|development\s*engineer|dev\b)|\bsde\b/i],
];

const MON_MAP = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const CITY_RULES = [
  [/vancouver|[温溫]哥[华華]/i, 'res.city.vancouver'],
  [/toronto|多[伦倫]多/i, 'res.city.toronto'],
  [/new york|[纽紐][约約]/i, 'res.city.new_york'],
  [/san francisco|bay area|[旧舊]金山|[湾灣][区區]/i, 'res.city.sf'],
  [/seattle|西雅[图圖]/i, 'res.city.seattle'],
  [/boston|波士[顿頓]/i, 'res.city.boston'],
  [/austin|[奥奧]斯汀/i, 'res.city.austin'],
  [/los angeles|洛杉[矶磯]/i, 'res.city.la'],
  [/boulder/i, 'res.city.boulder'],
  [/chicago|芝加哥/i, 'res.city.chicago'],
  [/london|[伦倫]敦/i, 'res.city.london'],
  [/singapore|新加坡/i, 'res.city.singapore'],
  [/shanghai|上海/i, 'res.city.shanghai'],
  [/beijing|北京/i, 'res.city.beijing'],
  [/taipei|[台臺]北/i, 'res.city.taipei'],
  [/hong kong|香港/i, 'res.city.hong_kong'],
  [/berlin|柏林/i, 'res.city.berlin'],
  [/sydney|悉尼|雪梨/i, 'res.city.sydney'],
  [/melbourne|墨[尔爾]本/i, 'res.city.melbourne'],
];

function u8ToStr(b) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
  return s;
}

function a85(buf) {
  const s = u8ToStr(buf).replace(/\s+/g, '');
  let out = [], grp = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (c === '~') break;
    if (c === 'z' && !grp.length) { out.push(0, 0, 0, 0); continue; }
    const v = s.charCodeAt(i) - 33;
    if (v < 0 || v > 84) continue;
    grp.push(v);
    if (grp.length === 5) {
      let n = 0;
      for (let k = 0; k < 5; k++) n = n * 85 + grp[k];
      out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
      grp = [];
    }
  }
  if (grp.length) {
    const pad = grp.length;
    while (grp.length < 5) grp.push(84);
    let m = 0;
    for (let j = 0; j < 5; j++) m = m * 85 + grp[j];
    out = out.concat([(m >>> 24) & 255, (m >>> 16) & 255, (m >>> 8) & 255, m & 255].slice(0, pad - 1));
  }
  return new Uint8Array(out);
}

function inflateBytes(bytes, raw) {
  return new Promise((resolve) => {
    try {
      const ds = new DecompressionStream(raw ? 'deflate-raw' : 'deflate');
      const st = new Blob([bytes]).stream().pipeThrough(ds);
      new Response(st).arrayBuffer().then((ab) => resolve(new Uint8Array(ab)), () => resolve(null));
    } catch (e) {
      resolve(null);
    }
  });
}

function pdfUnesc(x) {
  return x.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c) => {
    if (c === 'n') return '\n';
    if (c === 'r') return '\r';
    if (c === 't') return '\t';
    if (c === 'b') return '\b';
    if (c === 'f') return '\f';
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return c;
  });
}

function pdfHex(h) {
  h = h.replace(/[^0-9A-Fa-f]/g, '');
  let r = '';
  for (let i = 0; i + 1 < h.length; i += 2) r += String.fromCharCode(parseInt(h.substr(i, 2), 16));
  return r;
}

function pdfOps(body) {
  const re = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>|\[|\]|[-+]?\d*\.?\d+|\bT[jJdD]\b|\bT\*\b|\bET\b/g;
  let m, line = '';
  const lines = [];
  let inArr = 0;
  while ((m = re.exec(body))) {
    const tok = m[0];
    if (tok === '[') { inArr++; continue; }
    if (tok === ']') { inArr = Math.max(0, inArr - 1); continue; }
    if (m[1] !== undefined) { line += pdfUnesc(m[1]); continue; }
    if (m[2] !== undefined) { line += pdfHex(m[2]); continue; }
    if (/^[-+]?\d/.test(tok)) {
      if (inArr && parseFloat(tok) <= -150) line += ' ';
      continue;
    }
    if (tok === 'Td' || tok === 'TD' || tok === 'T*' || tok === 'ET') {
      if (line.trim()) lines.push(line.trim());
      line = '';
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines.join('\n');
}

function pdfText(buf) {
  const data = new Uint8Array(buf), s = u8ToStr(data), out = [], re = /stream\r?\n/g;
  function step() {
    const m = re.exec(s);
    if (!m) return Promise.resolve();
    const start = m.index + m[0].length;
    let end = s.indexOf('endstream', start);
    if (end < 0) return Promise.resolve();
    while (end > start && /[\r\n\s]/.test(s.charAt(end - 1))) end--;
    const ds = s.lastIndexOf('<<', m.index), dict = ds >= 0 ? s.slice(ds, m.index) : '';
    let bytes = data.subarray(start, end);
    if (/ASCII85Decode/.test(dict)) bytes = a85(bytes);
    if (/FlateDecode/.test(dict)) {
      return inflateBytes(bytes, false).then((inf) => {
        if (inf) {
          const body = u8ToStr(inf);
          if (/\bBT\b/.test(body) && /\bT[jJ]\b/.test(body)) out.push(pdfOps(body));
        }
        return step();
      });
    }
    const body2 = u8ToStr(bytes);
    if (/\bBT\b/.test(body2) && /\bT[jJ]\b/.test(body2)) out.push(pdfOps(body2));
    return step();
  }
  return Promise.resolve().then(step).then(() => out.join('\n'));
}

function docxText(buf) {
  const d = new Uint8Array(buf), n = d.length;
  let eocd = -1;
  for (let i = n - 4; i >= Math.max(0, n - 66000); i--) {
    if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) return Promise.resolve('');
  const u16 = (o) => d[o] | (d[o + 1] << 8);
  const u32 = (o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  const cnt = u16(eocd + 10);
  let p = u32(eocd + 16), found = null;
  for (let i = 0; i < cnt; i++) {
    if (u32(p) !== 0x02014b50) break;
    const method = u16(p + 10), csize = u32(p + 20), nameLen = u16(p + 28);
    const extraLen = u16(p + 30), cmtLen = u16(p + 32), loff = u32(p + 42);
    const nm = u8ToStr(d.subarray(p + 46, p + 46 + nameLen));
    if (nm === 'word/document.xml') {
      const lname = u16(loff + 26), lextra = u16(loff + 28), dstart = loff + 30 + lname + lextra;
      found = { method, bytes: d.subarray(dstart, dstart + csize) };
      break;
    }
    p += 46 + nameLen + extraLen + cmtLen;
  }
  if (!found) return Promise.resolve('');
  const readXml = (bytes) => {
    let xml = u8ToStr(bytes);
    xml = xml.replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
    return xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  };
  if (found.method === 0) return Promise.resolve(readXml(found.bytes));
  return inflateBytes(found.bytes, true).then((inf) => (inf ? readXml(inf) : ''));
}

export function nameFromFile(fn) {
  let base = String(fn || '').replace(/\.[a-z0-9]+$/i, '');
  base = base.replace(/(resume|cv|selfuse|final|v\d+|\(\d+\))/gi, ' ').replace(/[_\-\.]+/g, ' ').trim();
  let parts = base.split(/\s+/).filter((x) => /^[A-Za-z]{2,}$/.test(x));
  if (!parts.length) return '';
  parts = parts.slice(0, 2).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return parts.join(' ');
}

export function parseResume(raw) {
  const text = String(raw || '').replace(/\u0000/g, ' ');
  const flat = text.replace(/\s+/g, ' ');
  const lines = text.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out = { name: '', mail: '', school: '', major: '', cohort: '', visa: '', loc: '', type: '', roles: [], stack: [], salary: '' };

  const em = flat.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (em) out.mail = em[0];

  const bad = /^(resume|curriculum|vitae|profile|contact|cv)$/i;
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const ln = lines[i].replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (/@|\d/.test(ln)) continue;
    const words = ln.split(' ').filter(Boolean);
    if (words.length < 2 || words.length > 4) continue;
    if (words.some((w) => bad.test(w))) continue;
    if (!/^[A-Za-z.'\- ]+$/.test(ln)) continue;
    out.name = words.map((w) => (w.length > 1 ? (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) : w.toUpperCase())).join(' ');
    break;
  }

  const schoolRe = /((?:University|College|Institute|School) of [A-Z][A-Za-z .]+|[A-Z][A-Za-z .]+ (?:University|College|Institute))/;
  const cleanSchool = (v) => v.replace(/\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s*(\d{4})?[\s\S]*$/i, '')
    .replace(/[,\s]+$/, '').replace(/\s+/g, ' ').trim();
  let sm = null;
  for (let i = 0; i < lines.length; i++) {
    if (/GPA|Bachelor|Master|B\.S\.|M\.S\./.test(lines[i])) {
      const m1 = lines[i].match(schoolRe);
      if (m1) { sm = m1; break; }
    }
  }
  if (!sm) {
    for (let i = 0; i < lines.length; i++) {
      const m2 = lines[i].match(schoolRe);
      if (m2) { sm = m2; break; }
    }
  }
  if (sm) out.school = cleanSchool(sm[0]);

  const deg = flat.match(/(Master|Bachelor|Doctor|M\.S\.|B\.S\.|Ph\.D\.?)[^,\n]{0,70}/i);
  let major = '';
  if (deg) major = deg[0].split(/GPA|Sep\.|Aug\.|Jan\.|May|20\d\d/)[0].replace(/[|·,\s]+$/, '').replace(/\s+/g, ' ').trim();
  const gpa = flat.match(/GPA:?\s*([\d.]+)\s*\/\s*([\d.]+)/i);
  out.major = major ? (major + (gpa ? (' · GPA ' + gpa[1] + '/' + gpa[2]) : '')) : (gpa ? ('GPA ' + gpa[1] + '/' + gpa[2]) : '');

  let year = 0, mon = 0;
  const eduBlock = (flat.match(/Education[\s\S]{0,500}/i) || [''])[0];
  const ym = [], rx = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s*(20\d\d)/gi;
  let mm;
  while ((mm = rx.exec(eduBlock))) ym.push([mm[1], mm[2]]);
  if (ym.length) {
    ym.sort((a, b) => (+b[1]) - (+a[1]));
    year = +ym[0][1]; mon = MON_MAP[ym[0][0].slice(0, 3).toLowerCase()] || 0;
  }
  if (!year) { const g2 = flat.match(/(20\d\d)\s*[届屆]/); if (g2) year = +g2[1]; }
  if (year) {
    if (mon) {
      const monthLabel = fmtDate(new Date(year, mon - 1, 1), { month: 'short' }) || String(mon);
      out.cohort = t('res.parser.cohortMonth', { year, month: monthLabel });
    } else {
      out.cohort = t('res.parser.cohort', { year });
    }
  }

  if (/\bOPT\b|\bCPT\b/.test(flat)) out.visa = t('res.parser.visaOpt');
  else if (/H-?1B|sponsor/i.test(flat)) out.visa = t('res.parser.visaSponsor');
  else if (/citizen|permanent resident|green card/i.test(flat)) out.visa = t('res.parser.visaNone');

  for (let i = 0; i < CITY_RULES.length; i++) {
    if (CITY_RULES[i][0].test(flat)) { out.loc = t(CITY_RULES[i][1]); break; }
  }
  if (!out.loc) {
    const cm = flat.match(/([A-Z][a-z]+),\s*(BC|ON|QC|AB|NY|WA|MA|TX|IL|CO|GA|NC|VA|PA|NJ|CA)(?![a-z])/);
    if (cm) out.loc = cm[1] + ', ' + cm[2];
  }
  if (out.loc && /remote|[远遠][程端]/i.test(flat)) out.loc += ' · ' + t('res.parser.remoteOk');

  const startM = flat.match(/(?:available|start(?:ing)?|可入[职職]|可到[职職])[^.]{0,24}(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?[a-z]*\.?\s*(20\d\d)/i);
  out.type = startM
    ? t('res.parser.fullTimeStart', { year: startM[2] })
    : t('res.parser.fullTime');

  ROLE_DICT.forEach((r) => { if (r[1].test(flat) && out.roles.indexOf(r[0]) < 0) out.roles.push(r[0]); });
  if (!out.roles.length && /software/i.test(flat)) out.roles = ['Software Engineer'];
  out.roles = out.roles.slice(0, 4);

  SKILL_DICT.forEach((k) => { if (k[1].test(flat) && out.stack.indexOf(k[0]) < 0) out.stack.push(k[0]); });
  out.stack = out.stack.slice(0, 14);

  out.count = Object.keys(out).filter((k) => {
    const v = out[k];
    return Array.isArray(v) ? v.length > 0 : !!v;
  }).length;
  return out;
}

export function readResume(file) {
  const name = String((file && file.name) || '').toLowerCase();
  let p;
  if (/\.(txt|md|json)$/.test(name)) p = file.text();
  else if (/\.pdf$/.test(name)) p = file.arrayBuffer().then(pdfText);
  else if (/\.docx$/.test(name)) p = file.arrayBuffer().then(docxText);
  else p = Promise.resolve('');
  return p.catch(() => '').then((text) => {
    const r = parseResume(text);
    if (!r.name && !r.mail && !r.stack.length) {
      r.name = nameFromFile(file && file.name);
      r.count = r.name ? 1 : 0;
      r.weak = true;
    }
    return r;
  });
}
