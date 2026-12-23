// Crisp, zero-dependency inline SVG country/region flags (viewBox 0 0 24 18).
// Renders authentically on Windows, macOS, Linux, iOS, and Android (unlike Unicode flag emojis).
// Never emits text nodes inside SVGs so parent button textContent stays strictly the country name.

const STAR = (cx, cy, r = 1.1, fill = '#FFDE00') => {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.42;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push((cx + Math.cos(a) * rad).toFixed(2) + ',' + (cy + Math.sin(a) * rad).toFixed(2));
  }
  return '<polygon fill="' + fill + '" points="' + pts.join(' ') + '"/>';
};

const H3 = (c1, c2, c3) =>
  '<rect width="24" height="6" fill="' + c1 + '"/>'
  + '<rect y="6" width="24" height="6" fill="' + c2 + '"/>'
  + '<rect y="12" width="24" height="6" fill="' + c3 + '"/>';

const V3 = (c1, c2, c3) =>
  '<rect width="8" height="18" fill="' + c1 + '"/>'
  + '<rect x="8" width="8" height="18" fill="' + c2 + '"/>'
  + '<rect x="16" width="8" height="18" fill="' + c3 + '"/>';

const H2 = (c1, c2) =>
  '<rect width="24" height="9" fill="' + c1 + '"/>'
  + '<rect y="9" width="24" height="9" fill="' + c2 + '"/>';

const MINI_UJ =
  '<rect width="12" height="9" fill="#012169"/>'
  + '<path d="M0 0L12 9M12 0L0 9" stroke="#FFF" stroke-width="1.8"/>'
  + '<path d="M0 0L12 9M12 0L0 9" stroke="#C8102E" stroke-width=".85"/>'
  + '<rect x="4.8" width="2.4" height="9" fill="#FFF"/>'
  + '<rect y="3.3" width="12" height="2.4" fill="#FFF"/>'
  + '<rect x="5.4" width="1.2" height="9" fill="#C8102E"/>'
  + '<rect y="3.9" width="12" height="1.2" fill="#C8102E"/>';

const US_STARS = (() => {
  let s = '';
  const rows = [
    [1.8, 3.8, 5.8, 7.8, 9.8],
    [2.8, 4.8, 6.8, 8.8],
    [1.8, 3.8, 5.8, 7.8, 9.8],
    [2.8, 4.8, 6.8, 8.8],
  ];
  const ys = [1.8, 3.8, 5.8, 7.8];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      s += '<circle cx="' + rows[r][c] + '" cy="' + ys[r] + '" r=".52" fill="#FFF"/>';
    }
  }
  return s;
})();

const HK_PETALS = (() => {
  let s = '';
  for (let i = 0; i < 5; i++) {
    const deg = i * 72 - 18;
    s += '<ellipse cx="12" cy="5.7" rx="1.45" ry="3.1" fill="#FFF" transform="rotate(' + deg + ' 12 9)"/>';
  }
  return s + '<circle cx="12" cy="9" r="1.15" fill="#DE2910"/>';
})();

const FLAGS = {
  US:
    '<rect width="24" height="18" fill="#B22234"/>'
    + '<rect y="1.38" width="24" height="1.38" fill="#FFF"/>'
    + '<rect y="4.15" width="24" height="1.38" fill="#FFF"/>'
    + '<rect y="6.92" width="24" height="1.38" fill="#FFF"/>'
    + '<rect y="9.69" width="24" height="1.38" fill="#FFF"/>'
    + '<rect y="12.46" width="24" height="1.38" fill="#FFF"/>'
    + '<rect y="15.23" width="24" height="1.38" fill="#FFF"/>'
    + '<rect width="11.2" height="9.7" fill="#3C3B6E"/>'
    + US_STARS,

  CA:
    '<rect width="24" height="18" fill="#D80621"/>'
    + '<rect x="6" width="12" height="18" fill="#FFF"/>'
    + '<path fill="#D80621" d="M12 3.3l.9 2.3 1.4-.5-.5 2.4 1.9-.9-.4 1.1 1.4.6-2.2 1.8.4 1.1-2.4-.3v2.5h-.9v-2.5l-2.4.3.4-1.1-2.2-1.8 1.4-.6-.4-1.1 1.9.9-.5-2.4 1.4.5z"/>',

  GB:
    '<rect width="24" height="18" fill="#012169"/>'
    + '<path d="M0 0L24 18M24 0L0 18" stroke="#FFF" stroke-width="3.2"/>'
    + '<path d="M0 0L24 18M24 0L0 18" stroke="#C8102E" stroke-width="1.35"/>'
    + '<rect x="9.6" width="4.8" height="18" fill="#FFF"/>'
    + '<rect y="6.6" width="24" height="4.8" fill="#FFF"/>'
    + '<rect x="10.6" width="2.8" height="18" fill="#C8102E"/>'
    + '<rect y="7.6" width="24" height="2.8" fill="#C8102E"/>',

  CN:
    '<rect width="24" height="18" fill="#DE2910"/>'
    + STAR(4.6, 5.2, 2.35, '#FFDE00')
    + STAR(8.8, 2.3, 0.78, '#FFDE00')
    + STAR(10.3, 4.1, 0.78, '#FFDE00')
    + STAR(10.3, 6.4, 0.78, '#FFDE00')
    + STAR(8.8, 8.2, 0.78, '#FFDE00'),

  HK: '<rect width="24" height="18" fill="#DE2910"/>' + HK_PETALS,

  SG:
    H2('#EF3340', '#FFF')
    + '<circle cx="5.2" cy="4.5" r="2.75" fill="#FFF"/>'
    + '<circle cx="6.45" cy="4.5" r="2.4" fill="#EF3340"/>'
    + '<circle cx="8.4" cy="2.9" r=".55" fill="#FFF"/>'
    + '<circle cx="9.8" cy="4.0" r=".55" fill="#FFF"/>'
    + '<circle cx="9.25" cy="5.7" r=".55" fill="#FFF"/>'
    + '<circle cx="7.45" cy="5.7" r=".55" fill="#FFF"/>'
    + '<circle cx="6.95" cy="4.0" r=".55" fill="#FFF"/>',

  AU:
    '<rect width="24" height="18" fill="#00008B"/>'
    + MINI_UJ
    + STAR(6, 13.4, 1.85, '#FFF')
    + STAR(18.2, 4.2, 0.95, '#FFF')
    + STAR(21.1, 7.6, 0.95, '#FFF')
    + STAR(15.6, 8.4, 0.95, '#FFF')
    + STAR(18.3, 13.8, 1.05, '#FFF')
    + '<circle cx="19.6" cy="10.4" r=".55" fill="#FFF"/>',

  IN:
    H3('#FF9933', '#FFF', '#138808')
    + '<circle cx="12" cy="9" r="2.1" fill="none" stroke="#000080" stroke-width=".65"/>'
    + '<circle cx="12" cy="9" r=".55" fill="#000080"/>',

  DE: H3('#151515', '#DD0000', '#FFCE00'),
  FR: V3('#002395', '#FFF', '#ED2939'),
  NL: H3('#AE1C28', '#FFF', '#21468B'),

  ES:
    '<rect width="24" height="18" fill="#AA151B"/>'
    + '<rect y="4.5" width="24" height="9" fill="#F1BF00"/>'
    + '<rect x="5.4" y="6.8" width="2.8" height="4.2" rx=".7" fill="#AA151B"/>'
    + '<rect x="6.1" y="7.5" width="1.4" height="2.4" fill="#F1BF00"/>',

  SE:
    '<rect width="24" height="18" fill="#006AA7"/>'
    + '<rect x="7" width="3.2" height="18" fill="#FECC00"/>'
    + '<rect y="7.4" width="24" height="3.2" fill="#FECC00"/>',

  BR:
    '<rect width="24" height="18" fill="#009B3A"/>'
    + '<polygon fill="#FFDF00" points="12,2.2 21.8,9 12,15.8 2.2,9"/>'
    + '<circle cx="12" cy="9" r="3.45" fill="#002776"/>'
    + '<path d="M8.7 8.4c2.2-.8 4.6-.4 6.6 1" fill="none" stroke="#FFF" stroke-width=".9"/>',

  JP: '<rect width="24" height="18" fill="#FFF"/><circle cx="12" cy="9" r="4.6" fill="#BC002D"/>',

  KR:
    '<rect width="24" height="18" fill="#FFF"/>'
    + '<circle cx="12" cy="9" r="3.8" fill="#0047A0"/>'
    + '<path d="M8.2 9a3.8 3.8 0 0 1 7.6 0 1.9 1.9 0 0 1-3.8 0 1.9 1.9 0 0 0-3.8 0Z" fill="#CD2E3A"/>'
    + '<path d="M4.2 5.2l2.2-2.6M5.2 6l2.2-2.6M17.6 2.6l2.2 2.6M16.6 3.4l2.2 2.6M4.2 12.8l2.2 2.6M5.2 12l2.2 2.6M17.6 15.4l2.2-2.6M16.6 14.6l2.2-2.6" stroke="#151515" stroke-width=".95" stroke-linecap="round"/>',

  MX:
    V3('#006847', '#FFF', '#CE1126')
    + '<circle cx="12" cy="9.2" r="1.65" fill="#8C6239"/>'
    + '<circle cx="12" cy="8.8" r=".7" fill="#C49A6C"/>',

  PL: H2('#FFF', '#DC143C'),

  MY:
    '<rect width="24" height="18" fill="#CC0001"/>'
    + '<rect y="1.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect y="4.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect y="7.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect y="10.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect y="13.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect y="16.5" width="24" height="1.5" fill="#FFF"/>'
    + '<rect width="12" height="10.5" fill="#010066"/>'
    + '<circle cx="5.2" cy="5.25" r="2.7" fill="#FFCC00"/>'
    + '<circle cx="6.2" cy="5.25" r="2.2" fill="#010066"/>'
    + STAR(8.8, 5.25, 1.55, '#FFCC00'),

  IE: V3('#169B62', '#FFF', '#FF883E'),

  TW:
    '<rect width="24" height="18" fill="#FE0000"/>'
    + '<rect width="12" height="9" fill="#000095"/>'
    + '<circle cx="6" cy="4.5" r="2.25" fill="#FFF"/>',

  IT: V3('#009246', '#FFF', '#CE2B37'),

  PH:
    H2('#0038A8', '#CE1126')
    + '<polygon fill="#FFF" points="0,0 10.6,9 0,18"/>'
    + '<circle cx="3.8" cy="9" r="1.85" fill="#FCD116"/>'
    + '<circle cx="1.6" cy="3.1" r=".6" fill="#FCD116"/>'
    + '<circle cx="1.6" cy="14.9" r=".6" fill="#FCD116"/>'
    + '<circle cx="7.9" cy="9" r=".6" fill="#FCD116"/>',

  CH:
    '<rect width="24" height="18" fill="#D52B1E"/>'
    + '<rect x="10.2" y="4.2" width="3.6" height="9.6" fill="#FFF"/>'
    + '<rect x="7.2" y="7.2" width="9.6" height="3.6" fill="#FFF"/>',

  PT:
    '<rect width="9.6" height="18" fill="#006600"/>'
    + '<rect x="9.6" width="14.4" height="18" fill="#FF0000"/>'
    + '<circle cx="9.6" cy="9" r="2.9" fill="#FFCC00"/>'
    + '<rect x="8.3" y="7.5" width="2.6" height="3" rx=".7" fill="#FF0000"/>'
    + '<rect x="8.9" y="8.1" width="1.4" height="1.8" fill="#FFF"/>',

  CO:
    '<rect width="24" height="9" fill="#FCD116"/>'
    + '<rect y="9" width="24" height="4.5" fill="#003893"/>'
    + '<rect y="13.5" width="24" height="4.5" fill="#CE1126"/>',

  AE: H3('#00732F', '#FFF', '#151515') + '<rect width="6.2" height="18" fill="#FF0000"/>',

  IL:
    '<rect width="24" height="18" fill="#FFF"/>'
    + '<rect y="2.2" width="24" height="2" fill="#0038B8"/>'
    + '<rect y="13.8" width="24" height="2" fill="#0038B8"/>'
    + '<polygon points="12,5.6 15,10.8 9,10.8" fill="none" stroke="#0038B8" stroke-width=".85"/>'
    + '<polygon points="12,12.4 15,7.2 9,7.2" fill="none" stroke="#0038B8" stroke-width=".85"/>',

  BE: V3('#151515', '#FAE042', '#ED2939'),

  NO:
    '<rect width="24" height="18" fill="#BA0C2F"/>'
    + '<rect x="6.5" width="4" height="18" fill="#FFF"/>'
    + '<rect y="7" width="24" height="4" fill="#FFF"/>'
    + '<rect x="7.5" width="2" height="18" fill="#00205B"/>'
    + '<rect y="8" width="24" height="2" fill="#00205B"/>',

  TH:
    '<rect width="24" height="18" fill="#A51931"/>'
    + '<rect y="3" width="24" height="12" fill="#FFF"/>'
    + '<rect y="6" width="24" height="6" fill="#2D2A4A"/>',

  RO: V3('#002B7F', '#FCD116', '#CE1126'),
  VN: '<rect width="24" height="18" fill="#DA251D"/>' + STAR(12, 9.2, 4.1, '#FF0'),

  FI:
    '<rect width="24" height="18" fill="#FFF"/>'
    + '<rect x="7" width="3.8" height="18" fill="#003580"/>'
    + '<rect y="7.1" width="24" height="3.8" fill="#003580"/>',

  DK:
    '<rect width="24" height="18" fill="#C60C30"/>'
    + '<rect x="7" width="2.8" height="18" fill="#FFF"/>'
    + '<rect y="7.6" width="24" height="2.8" fill="#FFF"/>',

  SA:
    '<rect width="24" height="18" fill="#006C35"/>'
    + '<path d="M5.5 7.4h13M6.5 9.6h11" stroke="#FFF" stroke-width="1.3" stroke-linecap="round"/>'
    + '<path d="M7 12.6h10" stroke="#FFF" stroke-width="1" stroke-linecap="round"/>',

  AR:
    H3('#74ACDF', '#FFF', '#74ACDF')
    + '<circle cx="12" cy="9" r="1.85" fill="#F6B40E"/>',

  AT: H3('#ED2939', '#FFF', '#ED2939'),

  CZ:
    H2('#FFF', '#D7141A')
    + '<polygon fill="#11457E" points="0,0 11.4,9 0,18"/>',

  HU: H3('#CD2A3E', '#FFF', '#436F4D'),
  UA: H2('#0057B7', '#FFD700'),

  ZA:
    '<rect width="24" height="9" fill="#E03C31"/>'
    + '<rect y="9" width="24" height="9" fill="#001489"/>'
    + '<path d="M0 0L11 9L0 18M11 9H24" fill="none" stroke="#FFF" stroke-width="5.2"/>'
    + '<path d="M0 0L11 9L0 18M11 9H24" fill="none" stroke="#007749" stroke-width="3.2"/>'
    + '<polygon points="0,2.5 7.5,9 0,15.5" fill="#FFB81C"/>'
    + '<polygon points="0,4.2 5.4,9 0,13.8" fill="#151515"/>',

  ID: H2('#CE1126', '#FFF'),
  BG: H3('#FFF', '#00966E', '#D62612'),

  NZ:
    '<rect width="24" height="18" fill="#00247D"/>'
    + MINI_UJ
    + '<circle cx="18.4" cy="4.2" r="1.05" fill="#FFF"/><circle cx="18.4" cy="4.2" r=".6" fill="#CC142B"/>'
    + '<circle cx="21" cy="7.6" r="1.0" fill="#FFF"/><circle cx="21" cy="7.6" r=".55" fill="#CC142B"/>'
    + '<circle cx="16.1" cy="8.2" r="1.0" fill="#FFF"/><circle cx="16.1" cy="8.2" r=".55" fill="#CC142B"/>'
    + '<circle cx="18.4" cy="13.6" r="1.15" fill="#FFF"/><circle cx="18.4" cy="13.6" r=".68" fill="#CC142B"/>',

  LT: H3('#FDB913', '#006A44', '#C1272D'),

  CL:
    H2('#FFF', '#D52B1E')
    + '<rect width="9" height="9" fill="#0039A6"/>'
    + STAR(4.5, 4.6, 2.2, '#FFF'),

  PE: V3('#D91023', '#FFF', '#D91023'),

  CR:
    '<rect width="24" height="18" fill="#002B7F"/>'
    + '<rect y="3" width="24" height="12" fill="#FFF"/>'
    + '<rect y="6" width="24" height="6" fill="#CE1126"/>',

  TR:
    '<rect width="24" height="18" fill="#E30A17"/>'
    + '<circle cx="9.6" cy="9" r="4.1" fill="#FFF"/>'
    + '<circle cx="10.9" cy="9" r="3.3" fill="#E30A17"/>'
    + STAR(15.2, 9, 1.85, '#FFF'),

  EG: H3('#CE1126', '#FFF', '#151515') + '<circle cx="12" cy="9" r="1.45" fill="#C09300"/>',

  GR:
    '<rect width="24" height="18" fill="#0D5EAF"/>'
    + '<rect y="2" width="24" height="2" fill="#FFF"/>'
    + '<rect y="6" width="24" height="2" fill="#FFF"/>'
    + '<rect y="10" width="24" height="2" fill="#FFF"/>'
    + '<rect y="14" width="24" height="2" fill="#FFF"/>'
    + '<rect width="10" height="10" fill="#0D5EAF"/>'
    + '<rect x="4" width="2" height="10" fill="#FFF"/>'
    + '<rect y="4" width="10" height="2" fill="#FFF"/>',

  LU: H3('#EF3340', '#FFF', '#00A3E0'),

  MO:
    '<rect width="24" height="18" fill="#00785E"/>'
    + '<path d="M12 6.2c1.4 1.6 1.4 3.8 0 5-1.4-1.2-1.4-3.4 0-5Zm-3.1 2c1.7.8 2.6 2.2 2.4 3.6-1.6-.2-2.6-1.6-2.4-3.6Zm6.2 0c.2 2-.8 3.4-2.4 3.6-.2-1.4.7-2.8 2.4-3.6Z" fill="#FFF"/>'
    + '<path d="M8.2 13h7.6M9.4 14.7h5.2" stroke="#FFF" stroke-width=".95" stroke-linecap="round"/>'
    + '<circle cx="12" cy="3.6" r=".8" fill="#FFDE00"/>'
    + '<circle cx="9.2" cy="4.4" r=".55" fill="#FFDE00"/>'
    + '<circle cx="14.8" cy="4.4" r=".55" fill="#FFDE00"/>',

  QA:
    '<rect width="24" height="18" fill="#8A1538"/>'
    + '<polygon fill="#FFF" points="0,0 7.2,0 9.4,1.5 7.2,3 9.4,4.5 7.2,6 9.4,7.5 7.2,9 9.4,10.5 7.2,12 9.4,13.5 7.2,15 9.4,16.5 7.2,18 0,18"/>',

  PK:
    '<rect width="6" height="18" fill="#FFF"/>'
    + '<rect x="6" width="18" height="18" fill="#01411C"/>'
    + '<circle cx="14.6" cy="9" r="4.1" fill="#FFF"/>'
    + '<circle cx="16.1" cy="8.2" r="3.5" fill="#01411C"/>'
    + STAR(17.1, 6.7, 1.4, '#FFF'),

  RU: H3('#FFF', '#0039A6', '#D52B1E'),
};

export function countryFlagHTML(code) {
  const raw = String(code || '').trim().toUpperCase();
  const cc = raw === 'UK' ? 'GB' : raw;
  const inner = FLAGS[cc];
  if (inner) {
    return '<span class="fflag" aria-hidden="true">'
      + '<svg viewBox="0 0 24 18" width="22" height="16" preserveAspectRatio="none" focusable="false">'
      + inner
      + '</svg></span>';
  }
  const safe = /^[A-Z]{2}$/.test(cc) ? cc : 'GL';
  return '<span class="fflag fflag-iso" data-cc="' + safe + '" aria-hidden="true"></span>';
}
