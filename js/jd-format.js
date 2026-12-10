// Zero-cost block formatter for plain-text job descriptions:
// detects subheadings, natural paragraphs, and real bullet/numbered lists.

const BULLET_LINE_RE = /^(?:[•\-*–—]|\d{1,2}[.)])\s+(.+)$/;

const KNOWN_HEADING_RE = /^(?:our\s+mission|our\s+vision|our\s+values|about\s+(?:us|the\s+(?:company|team|role|job|position|opportunity))|who\s+we(?:'|’)?re\s+looking\s+for|what\s+you(?:'|’)?ll\s+(?:do|bring|need|get|love)|key\s+responsibilities|responsibilities|duties|qualifications|basic\s+qualifications|minimum\s+qualifications|preferred\s+qualifications|requirements|nice\s+to\s+have|benefits(?:\s+&\s+perks)?|perks(?:\s+&\s+benefits)?|compensation(?:\s+&\s+benefits)?|salary(?:\s+range)?|nyc\s+base\s+salary\s+range|equal\s+opportunity(?:\s+employer)?|岗位职责|任职要求|任职资格|加分项|福利待遇|关于我们|团队介绍)$/i;

function isHeadingLine(line, prevBlank, nextLine) {
  if (!line || line.length < 3 || line.length > 90) return false;
  if (BULLET_LINE_RE.test(line)) return false;
  if (/[.!?]$/.test(line) && !/(?:\.{3}|…)$/.test(line)) return false;

  if (KNOWN_HEADING_RE.test(line.replace(/[:：]+$/, '').trim())) return true;
  if (/[:：…]$|\.{3}$/.test(line) && line.length <= 75) return true;

  // Short title-like line separated from body paragraphs
  const words = line.split(/\s+/);
  const nextIsBodyOrBullet = Boolean(nextLine && (BULLET_LINE_RE.test(nextLine) || nextLine.length > line.length));
  if (
    prevBlank
    && words.length <= 6
    && line.length <= 45
    && !/[;,]$/.test(line)
    && /^[A-Z\u4e00-\u9fa5]/.test(line)
    && nextIsBodyOrBullet
  ) {
    return true;
  }

  return false;
}

/**
 * Format plain-text JD into clean `<h4 class="jdsubhead">`, `<p>`, and `<ul class="jdlist">`.
 */
export function formatJdBlocksHTML(text, esc) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let paraBuf = [];
  let listBuf = [];

  const flushPara = () => {
    if (!paraBuf.length) return;
    out.push('<p>' + paraBuf.map((l) => esc(l)).join('<br>') + '</p>');
    paraBuf = [];
  };

  const flushList = () => {
    if (!listBuf.length) return;
    out.push('<ul class="jdlist">' + listBuf.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>');
    listBuf = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushPara();
      // Keep a single <ul> across blank lines between consecutive bullet items.
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j += 1;
      if (j >= lines.length || !BULLET_LINE_RE.test(lines[j].trim())) {
        flushList();
      }
      continue;
    }

    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      flushPara();
      listBuf.push(bulletMatch[1].trim());
      continue;
    }

    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    if (isHeadingLine(line, prevBlank, nextLine)) {
      flushPara();
      flushList();
      out.push('<h4 class="jdsubhead">' + esc(line) + '</h4>');
      continue;
    }

    flushList();
    paraBuf.push(line);
  }

  flushPara();
  flushList();
  return out.join('');
}
