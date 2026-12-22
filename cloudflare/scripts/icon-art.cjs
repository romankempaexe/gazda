// Kresby ikon Family Grid a podaplikácií (512×512), všetky v rovnakom štýle:
// farebný prechod, biely tvar so tieňom a farebná značka (pri jednofarebnej ikone vyrezaná).
// variant: rounded | full | none; mono = jednofarebný badge do stavového riadku Androidu.

const APPS = {
  // Gazda: domček s fajkou
  gazda: {
    bg: ['#3ddc84', '#0f7a3d'],
    mark: ['#22c55e', '#15803d'],
    shadow: '#064e24',
    shape: (w) =>
      `<rect x="322" y="128" width="44" height="96" rx="10" fill="${w}"/>` +
      `<path d="M108 252 L256 132 L404 252 Z" fill="${w}" stroke="${w}" stroke-width="36" stroke-linejoin="round"/>` +
      `<rect x="140" y="226" width="232" height="186" rx="30" fill="${w}"/>`,
    stroke: 'M204 318 L240 354 L310 282',
  },
  // Nákupy: nákupný vozík s fajkou
  nakupy: {
    bg: ['#f9a8d4', '#be185d'],
    mark: ['#f472b6', '#be185d'],
    shadow: '#500724',
    shape: (w) =>
      `<path d="M106 150 L160 150 L204 318" fill="none" stroke="${w}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M168 188 L404 188 L372 318 L200 318 Z" fill="${w}" stroke="${w}" stroke-width="26" stroke-linejoin="round"/>` +
      `<circle cx="222" cy="378" r="30" fill="${w}"/><circle cx="352" cy="378" r="30" fill="${w}"/>`,
    stroke: 'M234 252 L268 284 L330 222',
    strokeWidth: 30,
  },
  // Family Grid: štyri dlaždice, v jednej srdce
  family: {
    bg: ['#8b8cf8', '#3730a3'],
    mark: ['#818cf8', '#4338ca'],
    shadow: '#1e1b4b',
    shape: (w) =>
      `<rect x="132" y="138" width="110" height="110" rx="30" fill="${w}"/>` +
      `<rect x="270" y="138" width="110" height="110" rx="30" fill="${w}"/>` +
      `<rect x="132" y="276" width="110" height="110" rx="30" fill="${w}"/>` +
      `<rect x="270" y="276" width="110" height="110" rx="30" fill="${w}"/>`,
    fill: 'M325 362 C295 343 285 326 291 312 C297 298 316 295 325 311 C334 295 353 298 359 312 C365 326 355 343 325 362 Z',
  },
  // Zdravko: srdce s krivkou pulzu
  zdravko: {
    bg: ['#7cc8f2', '#1f5f9e'],
    mark: ['#38a3e0', '#1d5fa0'],
    shadow: '#0c2f52',
    shape: (w) =>
      `<path d="M256 412 C116 322 92 238 134 184 C174 134 234 146 256 196 C278 146 338 134 378 184 C420 238 396 322 256 412 Z" fill="${w}" stroke="${w}" stroke-width="16" stroke-linejoin="round"/>`,
    stroke: 'M150 272 L212 272 L234 228 L264 322 L290 246 L306 272 L362 272',
    strokeWidth: 24,
  },
  // Zdravko – doplnok výživy: rovnaké srdce, zelené (ikona upozornenia na dávku doplnku)
  'zdravko-doplnok': {
    bg: ['#6ee7b7', '#047857'],
    mark: ['#10b981', '#047857'],
    shadow: '#022c22',
    shape: (w) =>
      `<path d="M256 412 C116 322 92 238 134 184 C174 134 234 146 256 196 C278 146 338 134 378 184 C420 238 396 322 256 412 Z" fill="${w}" stroke="${w}" stroke-width="16" stroke-linejoin="round"/>`,
    stroke: 'M150 272 L212 272 L234 228 L264 322 L290 246 L306 272 L362 272',
    strokeWidth: 24,
  },
  // Skládko: krabica s fajkou
  skladko: {
    bg: ['#fdba74', '#c2410c'],
    mark: ['#fb923c', '#c2410c'],
    shadow: '#5a1f04',
    shape: (w) =>
      `<path d="M128 206 L178 150 L334 150 L384 206 Z" fill="${w}" stroke="${w}" stroke-width="24" stroke-linejoin="round"/>` +
      `<rect x="132" y="228" width="248" height="178" rx="26" fill="${w}"/>`,
    stroke: 'M204 316 L240 352 L310 282',
  },
  // QuickStash: dva prekryté listy (kopírovanie) s kľúčom
  quickstash: {
    bg: ['#5eead4', '#0f766e'],
    mark: ['#2dd4bf', '#0f766e'],
    shadow: '#042f2e',
    shape: (w) =>
      `<rect x="112" y="112" width="208" height="232" rx="36" fill="${w}" opacity=".55"/>` +
      `<rect x="176" y="168" width="224" height="248" rx="38" fill="${w}"/>`,
    stroke: 'M248 268 m-34 0 a34 34 0 1 0 68 0 a34 34 0 1 0 -68 0 M282 268 L346 268 M322 268 L322 300 M346 268 L346 292',
    strokeWidth: 22,
  },
  // Financie: peňaženka so stĺpcovým grafom, ktorý rastie
  financie: {
    bg: ['#c4b5fd', '#6d28d9'],
    mark: ['#a78bfa', '#6d28d9'],
    shadow: '#2e1065',
    shape: (w) =>
      `<path d="M150 186 L318 120 L346 186 Z" fill="${w}" opacity=".55" stroke="${w}" stroke-width="20" stroke-linejoin="round"/>` +
      `<rect x="112" y="176" width="288" height="232" rx="38" fill="${w}"/>`,
    stroke: 'M196 352 L196 318 M256 352 L256 284 M316 352 L316 246',
    strokeWidth: 34,
  },
  // Kontakty: slúchadlo telefónu na karte telefónneho zoznamu
  kontakty: {
    bg: ['#fca5a5', '#b91c1c'],
    mark: ['#f87171', '#b91c1c'],
    shadow: '#450a0a',
    shape: (w) =>
      `<rect x="124" y="96" width="264" height="320" rx="42" fill="${w}"/>` +
      `<rect x="96" y="150" width="44" height="40" rx="14" fill="${w}" opacity=".55"/>` +
      `<rect x="96" y="236" width="44" height="40" rx="14" fill="${w}" opacity=".55"/>` +
      `<rect x="96" y="322" width="44" height="40" rx="14" fill="${w}" opacity=".55"/>`,
    fill:
      'M214 176 c10 -6 22 -3 28 7 l18 30 c6 10 3 22 -6 29 l-14 10 c8 22 26 40 48 50 l11 -14 c7 -9 19 -12 29 -6 l30 18 c10 6 13 18 7 28 l-10 17 c-8 13 -24 20 -40 16 c-64 -16 -114 -66 -130 -130 c-4 -16 3 -32 16 -40 Z',
  },
  // GYM: jednoručná činka s bleskom
  gym: {
    bg: ['#fcd34d', '#854d0e'],
    mark: ['#eab308', '#854d0e'],
    shadow: '#422006',
    shape: (w) =>
      `<rect x="84" y="216" width="40" height="80" rx="16" fill="${w}" opacity=".6"/>` +
      `<rect x="388" y="216" width="40" height="80" rx="16" fill="${w}" opacity=".6"/>` +
      `<rect x="116" y="150" width="76" height="212" rx="28" fill="${w}"/>` +
      `<rect x="320" y="150" width="76" height="212" rx="28" fill="${w}"/>` +
      `<rect x="180" y="206" width="152" height="100" rx="22" fill="${w}"/>`,
    fill: 'M272 214 L222 264 L252 264 L240 298 L290 248 L260 248 Z',
  },
};

function art({ app = 'gazda', scale = 1, background = 'rounded', mono = false } = {}) {
  const a = APPS[app];
  const rx = background === 'rounded' ? 'rx="116"' : '';
  const bg =
    background === 'none'
      ? ''
      : `<rect width="512" height="512" ${rx} fill="url(#bg)"/><rect width="512" height="256" ${rx} fill="url(#shine)"/>`;
  const sw = a.strokeWidth || 34;
  const markEl = (color) =>
    a.stroke
      ? `<path d="${a.stroke}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<path d="${a.fill}" fill="${color}"/>`;
  const defs =
    `<defs>` +
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.bg[0]}"/><stop offset="1" stop-color="${a.bg[1]}"/></linearGradient>` +
    `<linearGradient id="shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.mark[0]}"/><stop offset="1" stop-color="${a.mark[1]}"/></linearGradient>` +
    `<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="${a.shadow}" flood-opacity=".28"/></filter>` +
    (mono ? `<mask id="cut"><rect width="512" height="512" fill="#fff"/>${markEl('#000')}</mask>` : '') +
    `</defs>`;
  const t = `translate(256 262) scale(${scale}) translate(-256 -262)`;
  const g = mono
    ? `<g transform="${t}" mask="url(#cut)">${a.shape('#fff')}</g>`
    : `<g transform="${t}"><g filter="url(#shadow)">${a.shape('#ffffff')}</g>${markEl('url(#mark)')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}${bg}${g}</svg>`;
}

module.exports = { art, APPS: Object.keys(APPS) };
