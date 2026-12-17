import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT_DIR, 'README.md');

const FONT_400_PATH = path.join(
  ROOT_DIR,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'
);
const FONT_700_PATH = path.join(
  ROOT_DIR,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'
);

const [config, font400Buf, font700Buf] = await Promise.all([
  fs.readFile(CONFIG_PATH, 'utf8').then(JSON.parse),
  fs.readFile(FONT_400_PATH),
  fs.readFile(FONT_700_PATH),
]);

// Load real GitHub data if available; otherwise generate deterministic sample data
async function loadGitHubData() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.calendar?.weeks?.length && parsed?.stats) {
      return { ...parsed, isSample: false };
    }
  } catch {
    // Missing or unreadable -> fall back to sample data
  }
  return buildSampleData();
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSampleData() {
  const rng = mulberry32(14042026);
  const end = new Date('2026-12-15T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);

  const weeks = [];
  let currentWeek = [];
  let total = 0;

  // Align first week to Sunday
  const padStart = start.getUTCDay();
  for (let p = 0; p < padStart; p++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() - (padStart - p));
    currentWeek.push({
      date: d.toISOString().slice(0, 10),
      contributionCount: 0,
      contributionLevel: 'NONE',
    });
  }

  // Create a clear 19-day longest streak near late summer for demo visibility
  const cursor = new Date(start);
  let dayIdx = 0;
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10);
    let count = 0;
    const inLongest = dayIdx >= 220 && dayIdx <= 238;
    const inCurrent = dayIdx >= 357;
    if (inLongest) {
      count = 2 + Math.floor(rng() * 11);
    } else if (inCurrent) {
      count = 1 + Math.floor(rng() * 7);
    } else {
      const r = rng();
      if (r > 0.36) {
        count = 1 + Math.floor(Math.pow(rng(), 1.8) * 14);
      }
    }
    const level =
      count === 0
        ? 'NONE'
        : count <= 2
          ? 'FIRST_QUARTILE'
          : count <= 5
            ? 'SECOND_QUARTILE'
            : count <= 9
              ? 'THIRD_QUARTILE'
              : 'FOURTH_QUARTILE';

    total += count;
    currentWeek.push({ date: iso, contributionCount: count, contributionLevel: level });
    if (currentWeek.length === 7) {
      weeks.push({ contributionDays: currentWeek });
      currentWeek = [];
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    dayIdx++;
  }
  if (currentWeek.length) {
    weeks.push({ contributionDays: currentWeek });
  }

  const allDays = weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(allDays);

  return {
    isSample: true,
    fetchedAt: null,
    username: config.username,
    followers: 0,
    stats: {
      commits: 412,
      prs: 28,
      issues: 19,
      stars: 34,
      repos: 24,
    },
    calendar: {
      totalContributions: total,
      weeks,
    },
    streaks,
    languages: [
      { name: 'TypeScript', percent: 38, color: '#3178C6' },
      { name: 'Python', percent: 24, color: '#3572A5' },
      { name: 'JavaScript', percent: 18, color: '#F1E05A' },
      { name: 'SQL', percent: 10, color: '#E38C00' },
      { name: 'Other', percent: 10, color: '#A98F8B' },
    ],
  };
}

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let run = { count: 0, start: null, end: null };
  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (run.count === 0) run = { count: 1, start: day.date, end: day.date };
      else {
        run.count += 1;
        run.end = day.date;
      }
      if (run.count > longest.count) longest = { ...run };
    } else {
      run = { count: 0, start: null, end: null };
    }
  }
  let current = { count: 0, start: null, end: null };
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].contributionCount === 0) idx -= 1;
  if (idx >= 0 && sorted[idx].contributionCount > 0) {
    current.end = sorted[idx].date;
    while (idx >= 0 && sorted[idx].contributionCount > 0) {
      current.count += 1;
      current.start = sorted[idx].date;
      idx -= 1;
    }
  }
  return { longest, current };
}

function esc(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function formatDateRange(start, end) {
  if (!start || !end) return '—';
  const fmt = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[m - 1]} ${d}`;
  };
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

function wrapText(text, maxChars, maxLines = 3) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  // Truncate last line cleanly if words remain
  const joined = lines.join(' ');
  const full = words.join(' ');
  if (joined.length < full.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    if (last.length > maxChars - 1) last = last.slice(0, maxChars - 1);
    lines[lines.length - 1] = `${last.replace(/[,.;:\s]+$/, '')}…`;
  }
  return lines;
}

// Custom crisp line icons for slugs not in simple-icons (e.g. LinkedIn)
const FALLBACK_ICONS = {
  linkedin: `<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3.2"/><path d="M8 10.5v6"/><circle cx="8" cy="7.5" r="0.6" fill="currentColor" stroke="none"/><path d="M12 16.5v-6m0 2c0-1.4 1.1-2.3 2.5-2.3 1.4 0 2 1 2 2.4v3.9"/></g>`,
  globe: `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></g>`,
};

function getIconMarkup(slug, size, x, y, color, { brandColor = false, isDark = false } = {}) {
  const key = slug ? 'si' + slug[0].toUpperCase() + slug.slice(1) : '';
  const icon = key && simpleIcons[key];
  if (icon?.path) {
    let fill = color;
    if (brandColor && icon.hex) {
      const hex = `#${icon.hex}`;
      // Ensure very dark brand icons (e.g. Next.js, Vercel, Prisma) stay legible in dark mode
      const r = parseInt(icon.hex.slice(0, 2), 16);
      const g = parseInt(icon.hex.slice(2, 4), 16);
      const b = parseInt(icon.hex.slice(4, 6), 16);
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      fill = isDark && luma < 45 ? '#FBF3EC' : hex;
    }
    const scale = size / 24;
    return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(4)})"><path d="${icon.path}" fill="${fill}"/></g>`;
  }
  const fallback = FALLBACK_ICONS[slug] || FALLBACK_ICONS.globe;
  const scale = size / 24;
  return `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(4)})" style="color:${color}">${fallback}</g>`;
}

// 5x7 pixel font for header name (uppercase A-Z, 0-9, space, dot, hyphen)
const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '11100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['000', '000', '000', '000', '000', '011', '011'],
};

// Subset JetBrains Mono to only characters present in a given card
async function buildFontCss(textSample) {
  const uniqueChars = [...new Set((textSample + ' ').split(''))].join('');
  const [sub400, sub700] = await Promise.all([
    subsetFont(font400Buf, uniqueChars, { targetFormat: 'woff2' }),
    subsetFont(font700Buf, uniqueChars, { targetFormat: 'woff2' }),
  ]);
  return `
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  font-display: block;
  src: url(data:font/woff2;base64,${sub400.toString('base64')}) format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 700;
  font-display: block;
  src: url(data:font/woff2;base64,${sub700.toString('base64')}) format('woff2');
}`.trim();
}

function wrapSvg({ width, height, title, mode, fontCss, css, defs = '', body }) {
  const t = config.theme[mode];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <defs>
    ${defs}
  </defs>
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  </style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="12" fill="${t.card}" stroke="${t.border}" stroke-width="1.5"/>
  ${body}
</svg>
`;
}

// Convert light/dark logo PNG to 40x40 grid data using sharp
async function readLogoGrid(mode) {
  const logoRel = config.avatar?.[mode] || config.avatar?.light;
  const logoPath = path.join(ROOT_DIR, logoRel);
  const size = 40;
  const { data, info } = await sharp(logoPath)
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const cells = [];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const idx = (y * info.width + x) * info.channels;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      if (a < 28) {
        cells.push({ x, y, kind: 'empty', level: 0 });
        continue;
      }

      // Detect red/orange accent wedge vs neutral D body
      const isAccent = r - Math.max(g, b) > 45 && r > 120;
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (isAccent) {
        // Map coverage/brightness into 7 accent shades
        const alphaWeight = a / 255;
        const level = Math.min(6, Math.max(0, Math.round(alphaWeight * 5.2 + (1 - Math.abs(luma - 0.5)))));
        cells.push({ x, y, kind: 'accent', level });
      } else {
        // Neutral body: in light mode darker is stronger, in dark mode lighter is stronger
        const strength = mode === 'light' ? (1 - luma) * (a / 255) : luma * (a / 255);
        const level = Math.min(6, Math.max(1, Math.round(strength * 6)));
        cells.push({ x, y, kind: 'neutral', level });
      }
    }
  }
  return cells;
}

function sampleBadge(x, y, mode, text = 'SAMPLE DATA') {
  const t = config.theme[mode];
  const w = Math.max(76, text.length * 6.8 + 16);
  return `<g transform="translate(${x - w}, ${y})">
    <rect x="0" y="0" width="${w.toFixed(1)}" height="20" rx="4" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    <text x="${(w / 2).toFixed(1)}" y="13.5" text-anchor="middle" font-size="9" font-weight="700" fill="${t.muted}" letter-spacing="0.4">${esc(text)}</text>
  </g>`;
}

// ── 1. HEADER CARD (1280 x 420) ────────────────────────────────────────────
async function renderHeader(mode, logoCells) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 420;
  const name = (config.name || config.username).toUpperCase().slice(0, 8);

  // Left: 40x40 rounded square grid for logo
  const logoCell = 6.2;
  const logoGap = 1.6;
  const logoStep = logoCell + logoGap;
  const logoX0 = 48;
  const logoY0 = Math.round((height - (40 * logoStep - logoGap)) / 2);

  let logoRects = '';

  // Group cells into wave bands for smooth CSS ripple without 1600 distinct keyframe rules
  for (const c of logoCells) {
    const px = logoX0 + c.x * logoStep;
    const py = logoY0 + c.y * logoStep;
    if (c.kind === 'empty') {
      logoRects += `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${logoCell}" height="${logoCell}" rx="1.6" fill="${t.squares[0]}" opacity="0.22"/>`;
      continue;
    }
    const palette = c.kind === 'accent' ? t.logoAccent : t.logoNeutral;
    const fill = palette[c.level];
    const delay = ((c.x + c.y) * 0.018).toFixed(3);
    logoRects += `<rect class="lp" style="animation-delay:${delay}s" x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${logoCell}" height="${logoCell}" rx="1.6" fill="${fill}"/>`;
  }

  // Right: 5x7 pixel font name on a contribution-style grid
  const glyphs = name.split('').map((ch) => PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[' ']);
  const textCols = glyphs.reduce((s, g) => s + g[0].length + 1, -1);
  const padX = 2;
  const padY = 2;
  const cols = textCols + padX * 2;
  const rows = 7 + padY * 2;

  const rightAreaX = 412;
  const rightAreaW = width - rightAreaX - 48;
  const gap = 3;
  const cell = Math.min(13.2, (rightAreaW - (cols - 1) * gap) / cols);
  const step = cell + gap;
  const gridW = cols * step - gap;
  const gridH = rows * step - gap;
  const gridX0 = rightAreaX;
  const gridY0 = 86;

  // Build bitmap lookup
  const bitmap = Array.from({ length: rows }, () => Array(cols).fill(false));
  let colCursor = padX;
  for (const g of glyphs) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < g[r].length; c++) {
        if (g[r][c] === '1') bitmap[padY + r][colCursor + c] = true;
      }
    }
    colCursor += g[0].length + 1;
  }

  const rng = mulberry32(mode === 'light' ? 99 : 42);
  let nameGridRects = '';
  let nameClipRects = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = gridX0 + c * step;
      const py = gridY0 + r * step;
      const isName = bitmap[r][c];
      const bgLevel = rng() > 0.72 ? 2 : rng() > 0.38 ? 1 : 0;
      const baseFill = t.squares[bgLevel];
      const delay = (0.1 + c * 0.032 + r * 0.018).toFixed(3);

      // Background square (starts as random contribution graph, fades softly during reveal)
      nameGridRects += `<rect class="bgq" style="animation-delay:${delay}s" x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="2.6" fill="${baseFill}"/>`;
      if (isName) {
        const nameFill = r <= 2 ? t.squares[4] : t.squares[3];
        nameGridRects += `<rect class="nmq" style="animation-delay:${delay}s" x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="2.6" fill="${nameFill}"/>`;
        nameClipRects += `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="2.6"/>`;
      }
    }
  }

  // Eyebrow badge above name
  const eyebrow = `${config.username} // PROFILE`;
  const roleLine = config.role;
  const locLine = config.location;
  const statusLine = `open to building · ${config.links?.[0]?.handle || ''}`;

  const textSample = `${eyebrow}${roleLine}${locLine}${statusLine}${config.fullName}`;
  const fontCss = await buildFontCss(textSample);

  const defs = `
    <clipPath id="nameClip">
      ${nameClipRects}
    </clipPath>
    <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${mode === 'light' ? '#FFFFFF' : '#FF8A8E'}" stop-opacity="0"/>
      <stop offset="48%" stop-color="${mode === 'light' ? '#FFFFFF' : '#FF8A8E'}" stop-opacity="${mode === 'light' ? '0.35' : '0.32'}"/>
      <stop offset="52%" stop-color="${mode === 'light' ? '#FFFFFF' : '#FF8A8E'}" stop-opacity="${mode === 'light' ? '0.35' : '0.32'}"/>
      <stop offset="100%" stop-color="${mode === 'light' ? '#FFFFFF' : '#FF8A8E'}" stop-opacity="0"/>
    </linearGradient>
  `;

  const css = `
    .lp {
      transform-box: fill-box;
      transform-origin: center;
      animation: logoPop 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes logoPop {
      0%, 4% { opacity: 0.06; transform: scale(0.25); }
      16%, 72% { opacity: 1; transform: scale(1); }
      84%, 100% { opacity: 0.06; transform: scale(0.25); }
    }
    .nmq {
      transform-box: fill-box;
      transform-origin: center;
      animation: nameLight 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes nameLight {
      0%, 8% { opacity: 0; transform: scale(0.25); }
      20%, 72% { opacity: 1; transform: scale(1); }
      84%, 100% { opacity: 0; transform: scale(0.25); }
    }
    .bgq {
      animation: bgDim 8s ease infinite;
    }
    @keyframes bgDim {
      0%, 10% { opacity: 0.92; }
      24%, 72% { opacity: 0.14; }
      86%, 100% { opacity: 0.92; }
    }
    .sweep {
      animation: sweepMove 8s ease-in-out infinite;
    }
    @keyframes sweepMove {
      0%, 28% { transform: translateX(-260px); opacity: 0; }
      34% { opacity: 1; }
      60% { transform: translateX(${(gridW + 220).toFixed(0)}px); opacity: 1; }
      66%, 100% { transform: translateX(${(gridW + 220).toFixed(0)}px); opacity: 0; }
    }
    .fadeMeta {
      animation: metaIn 8s ease infinite;
    }
    @keyframes metaIn {
      0%, 10% { opacity: 0; transform: translateY(8px); }
      22%, 72% { opacity: 1; transform: translateY(0); }
      85%, 100% { opacity: 0; transform: translateY(6px); }
    }
  `;

  const metaY = gridY0 + gridH + 42;
  const body = `
    ${logoRects}
    <g class="fadeMeta">
      <rect x="${rightAreaX}" y="46" width="8" height="8" rx="2" fill="${t.squares[3]}"/>
      <rect x="${rightAreaX + 12}" y="46" width="8" height="8" rx="2" fill="${t.squares[2]}"/>
      <text x="${rightAreaX + 28}" y="54" font-size="11.5" font-weight="700" fill="${t.muted}" letter-spacing="1.2">${esc(eyebrow)}</text>
    </g>

    ${nameGridRects}
    <g clip-path="url(#nameClip)">
      <rect class="sweep" x="${gridX0}" y="${gridY0}" width="180" height="${gridH.toFixed(1)}" fill="url(#sweepGrad)"/>
    </g>

    <g class="fadeMeta">
      <text x="${rightAreaX}" y="${metaY}" font-size="22" font-weight="700" fill="${t.text}">${esc(roleLine)}</text>
      <g transform="translate(${rightAreaX}, ${metaY + 24})">
        <rect x="0" y="-9" width="9" height="9" rx="2" fill="${t.squares[4]}"/>
        <text x="17" y="0" font-size="14" fill="${t.muted}">${esc(locLine)}</text>
        <text x="175" y="0" font-size="14" fill="${t.border}">|</text>
        <rect x="198" y="-9" width="9" height="9" rx="2" fill="${t.squares[3]}"/>
        <text x="215" y="0" font-size="14" fill="${t.muted}">${esc(statusLine)}</text>
      </g>
    </g>

    <g transform="translate(${width - 148}, ${height - 34})">
      ${t.squares.map((sq, i) => `<rect x="${i * 18}" y="0" width="12" height="12" rx="2.5" fill="${sq}"/>`).join('')}
    </g>
  `;

  return wrapSvg({
    width,
    height,
    title: `${config.fullName} — GitHub Profile Header`,
    mode,
    fontCss,
    css,
    defs,
    body,
  });
}

// ── 2. ABOUT CARD (git log --graph) (1280 x 290) ─────────────────────────────
async function renderAbout(mode) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 290;
  const commits = config.about.map((item, idx) => ({
    ...item,
    hash: shortHash(`${item.message}:${item.date}`),
    isHead: idx === 0,
  }));

  const rowH = 48;
  const startY = 88;
  const graphX = 56;
  const lineTop = startY;
  const lineBottom = startY + (commits.length - 1) * rowH;
  const lineLen = lineBottom - lineTop;

  const heading = '$ git log --graph --oneline --decorate';
  const textSample =
    heading +
    ' (HEAD -> main) main about' +
    commits.map((c) => `${c.hash} ${c.message} ${c.date}`).join('');
  const fontCss = await buildFontCss(textSample);

  const css = `
    .branchLine {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawBranch 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes drawBranch {
      0%, 4% { stroke-dashoffset: ${lineLen}; }
      26%, 72% { stroke-dashoffset: 0; }
      86%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    .commitRow {
      animation: commitIn 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes commitIn {
      0%, 5% { opacity: 0; transform: translateX(-14px); }
      18%, 72% { opacity: 1; transform: translateX(0); }
      85%, 100% { opacity: 0; transform: translateX(10px); }
    }
    .headNode {
      transform-box: fill-box;
      transform-origin: center;
      animation: headPulse 8s ease infinite;
    }
    @keyframes headPulse {
      0%, 10% { opacity: 0; transform: scale(0.4); }
      18%, 45% { opacity: 1; transform: scale(1.22); }
      54%, 72% { opacity: 1; transform: scale(1); }
      85%, 100% { opacity: 0; transform: scale(0.4); }
    }
  `;

  let rowsMarkup = '';
  commits.forEach((c, idx) => {
    const y = startY + idx * rowH;
    const delay = (idx * 0.22).toFixed(2);
    const nodeColor = c.isHead ? t.squares[4] : t.squares[Math.max(1, 3 - idx)];
    const refText = c.isHead ? '\u00A0\u00A0(HEAD -> main)' : '';
    const refColor = t.accent;

    rowsMarkup += `
      <g class="commitRow" style="animation-delay:${delay}s">
        <rect class="${c.isHead ? 'headNode' : ''}" x="${graphX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${nodeColor}" stroke="${t.card}" stroke-width="2"/>
        <text x="90" y="${y + 5}" font-size="14" font-weight="700" fill="${t.accent}">${c.hash}</text>
        <text x="174" y="${y + 5}" font-size="15" font-weight="${c.isHead ? '700' : '400'}" fill="${t.text}">${esc(c.message)}${
          refText ? `<tspan fill="${refColor}" font-weight="700">${esc(refText)}</tspan>` : ''
        }</text>
        <rect x="${width - 140}" y="${y - 12}" width="92" height="24" rx="5" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="${width - 94}" y="${y + 4}" text-anchor="middle" font-size="12" fill="${t.muted}">${esc(c.date)}</text>
      </g>
    `;
  });

  const body = `
    <rect x="32" y="28" width="12" height="12" rx="2.5" fill="${t.squares[4]}"/>
    <text x="54" y="39" font-size="13.5" font-weight="700" fill="${t.muted}">${esc(heading)}</text>
    <line x1="32" y1="54" x2="${width - 32}" y2="54" stroke="${t.border}" stroke-width="1"/>

    <line class="branchLine" x1="${graphX}" y1="${lineTop}" x2="${graphX}" y2="${lineBottom}" stroke="${t.squares[2]}" stroke-width="3" stroke-linecap="round"/>
    ${rowsMarkup}
  `;

  return wrapSvg({
    width,
    height,
    title: 'About — git log graph',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 3. STACK CARD (8 square tiles per row) (1280 x 368) ──────────────────────
async function renderStack(mode) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 368;
  const cols = 8;
  const items = config.stack.slice(0, 16);
  const rows = Math.ceil(items.length / cols);

  const padX = 36;
  const gap = 16;
  const tileW = (width - padX * 2 - (cols - 1) * gap) / cols;
  const tileH = 124;
  const startY = 74;

  const heading = 'stack';
  const countText = `ls ~/stack | wc -l   ${items.length}`;
  const textSample = heading + countText + items.map((s) => s.name).join('');
  const fontCss = await buildFontCss(textSample);

  const css = `
    .tile {
      transform-box: fill-box;
      transform-origin: center;
      animation: tileFlip 8.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes tileFlip {
      0%, 2% { opacity: 0; transform: scaleX(0.06) scaleY(0.9); }
      14%, 74% { opacity: 1; transform: scaleX(1) scaleY(1); }
      86%, 100% { opacity: 0; transform: scaleX(0.06) scaleY(0.9); }
    }
  `;

  let tiles = '';
  items.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const delay = (idx * 0.085).toFixed(3);
    const badgeColor = t.squares[1 + ((r + c) % 4)];

    tiles += `
      <g class="tile" style="animation-delay:${delay}s">
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tileW.toFixed(1)}" height="${tileH}" rx="10" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1.2"/>
        <rect x="${(x + tileW - 18).toFixed(1)}" y="${(y + 10).toFixed(1)}" width="8" height="8" rx="2" fill="${badgeColor}"/>
        ${getIconMarkup(item.icon, 38, x + (tileW - 38) / 2, y + 28, t.text, { brandColor: true, isDark: mode === 'dark' })}
        <text x="${(x + tileW / 2).toFixed(1)}" y="${(y + 98).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="${t.text}">${esc(item.name)}</text>
      </g>
    `;
  });

  const body = `
    <rect x="36" y="28" width="12" height="12" rx="2.5" fill="${t.squares[3]}"/>
    <text x="58" y="39" font-size="13.5" font-weight="700" fill="${t.muted}" letter-spacing="0.8">${esc(heading)}</text>
    <text x="${width - 36}" y="39" text-anchor="end" font-size="12" fill="${t.muted}">${esc(countText)}</text>
    <line x1="36" y1="54" x2="${width - 36}" y2="54" stroke="${t.border}" stroke-width="1"/>
    ${tiles}
  `;

  return wrapSvg({
    width,
    height,
    title: 'Tech Stack',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 4. STATS CARD (half width: 630 x 300) ────────────────────────────────────
async function renderStats(mode, data) {
  const t = config.theme[mode];
  const width = 630;
  const height = 300;
  const heading = 'STATS // ACTIVITY';

  const metrics = [
    { key: 'Commits', val: data.stats.commits },
    { key: 'PRs', val: data.stats.prs },
    { key: 'Issues', val: data.stats.issues },
    { key: 'Stars', val: data.stats.stars },
    { key: 'Repos', val: data.stats.repos },
  ];

  const maxLog = Math.max(1, ...metrics.map((m) => Math.log10(m.val + 1)));
  const maxBlocks = 9;
  const blockW = 64;
  const blockH = 13;
  const blockGap = 4;
  const stepY = blockH + blockGap;
  const baseY = 238;
  const startX = 62;
  const colGap = 46;

  const textSample =
    heading +
    'SAMPLE DATA' +
    metrics.map((m) => `${m.key}${m.val}`).join('');
  const fontCss = await buildFontCss(textSample);

  const css = `
    .blk {
      animation: blockDrop 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes blockDrop {
      0%, 2% { opacity: 0; transform: translateY(-28px); }
      14%, 74% { opacity: 1; transform: translateY(0); }
      86%, 100% { opacity: 0; transform: translateY(14px); }
    }
    .valTxt {
      animation: valFade 8s ease infinite;
    }
    @keyframes valFade {
      0%, 10% { opacity: 0; transform: translateY(-8px); }
      22%, 74% { opacity: 1; transform: translateY(0); }
      86%, 100% { opacity: 0; }
    }
  `;

  let colsMarkup = '';
  metrics.forEach((m, i) => {
    const x = startX + i * (blockW + colGap);
    const ratio = m.val > 0 ? Math.log10(m.val + 1) / maxLog : 0;
    const count = m.val > 0 ? Math.max(1, Math.round(ratio * maxBlocks)) : 0;

    // Empty tower ghost slots
    for (let b = 0; b < maxBlocks; b++) {
      const y = baseY - b * stepY - blockH;
      colsMarkup += `<rect x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="2.5" fill="${t.squares[0]}" opacity="0.55"/>`;
    }

    // Filled stacked blocks dropping in
    for (let b = 0; b < count; b++) {
      const y = baseY - b * stepY - blockH;
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const delay = (i * 0.14 + b * 0.055).toFixed(3);
      colsMarkup += `<rect class="blk" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="2.5" fill="${t.squares[shadeIdx]}"/>`;
    }

    const labelY = baseY - Math.max(count, 0) * stepY - 12;
    const numDelay = (i * 0.14 + count * 0.055).toFixed(3);
    colsMarkup += `
      <text class="valTxt" style="animation-delay:${numDelay}s" x="${x + blockW / 2}" y="${labelY}" text-anchor="middle" font-size="16" font-weight="700" fill="${t.text}">${m.val.toLocaleString('en-US')}</text>
      <text x="${x + blockW / 2}" y="264" text-anchor="middle" font-size="12.5" font-weight="700" fill="${t.muted}">${esc(m.key)}</text>
    `;
  });

  const body = `
    <rect x="28" y="24" width="12" height="12" rx="2.5" fill="${t.squares[4]}"/>
    <text x="50" y="35" font-size="13" font-weight="700" fill="${t.muted}" letter-spacing="0.8">${esc(heading)}</text>
    ${data.isSample ? sampleBadge(width - 28, 19, mode) : ''}
    <line x1="28" y1="49" x2="${width - 28}" y2="49" stroke="${t.border}" stroke-width="1"/>
    ${colsMarkup}
  `;

  return wrapSvg({
    width,
    height,
    title: 'GitHub Stats',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 5. LANGUAGES CARD (half width: 630 x 300) ────────────────────────────────
async function renderLanguages(mode, data) {
  const t = config.theme[mode];
  const width = 630;
  const height = 300;
  const heading = 'LANGUAGES // 10×10 GRID';

  // Build top 5 entries totaling exactly 100 squares
  const rawTop = data.languages.slice(0, 4);
  const usedPct = rawTop.reduce((s, l) => s + l.percent, 0);
  const rest = Math.max(0, 100 - usedPct);
  const langs = [...rawTop];
  if (rest >= 1 && data.languages.length > 4) {
    langs.push({ name: 'Other', percent: rest });
  }
  const sum = langs.reduce((s, l) => s + l.percent, 0) || 1;
  const counts = langs.map((l) => Math.max(1, Math.round((l.percent / sum) * 100)));
  let diff = 100 - counts.reduce((s, c) => s + c, 0);
  if (counts.length > 0 && diff !== 0) {
    counts[0] = Math.max(1, counts[0] + diff);
  }

  // Distinct warm/accent palette derived from theme
  const swatchColors =
    mode === 'light'
      ? [t.squares[4], t.squares[3], t.squares[2], t.squares[1], '#A98F8B']
      : [t.squares[4], t.squares[3], t.squares[2], t.squares[1], '#6D504E'];

  const cellColors = [];
  langs.forEach((l, i) => {
    for (let k = 0; k < counts[i]; k++) {
      if (cellColors.length < 100) cellColors.push(swatchColors[i % swatchColors.length]);
    }
  });
  while (cellColors.length < 100) cellColors.push(t.squares[0]);

  const cell = 17;
  const gap = 4;
  const step = cell + gap;
  const gridX0 = 36;
  const gridY0 = 69;

  const textSample =
    heading +
    'SAMPLE DATA each square = 1%' +
    langs.map((l, i) => `${l.name}${counts[i]}%`).join('');
  const fontCss = await buildFontCss(textSample);

  const css = `
    .lq {
      transform-box: fill-box;
      transform-origin: center;
      animation: langPop 8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes langPop {
      0%, 2% { opacity: 0.1; transform: scale(0.3); }
      14%, 74% { opacity: 1; transform: scale(1); }
      86%, 100% { opacity: 0.1; transform: scale(0.3); }
    }
  `;

  let gridMarkup = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gridX0 + c * step;
    const y = gridY0 + r * step;
    const delay = (i * 0.016).toFixed(3);
    gridMarkup += `<rect class="lq" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.2" fill="${cellColors[i]}"/>`;
  }

  let legendMarkup = '';
  const lx = 286;
  langs.forEach((l, i) => {
    const ly = 86 + i * 36;
    const pct = counts[i];
    legendMarkup += `
      <rect x="${lx}" y="${ly - 12}" width="14" height="14" rx="3" fill="${swatchColors[i % swatchColors.length]}"/>
      <text x="${lx + 24}" y="${ly}" font-size="14" font-weight="700" fill="${t.text}">${esc(l.name)}</text>
      <text x="${width - 36}" y="${ly}" text-anchor="end" font-size="14" font-weight="700" fill="${t.muted}">${pct}%</text>
    `;
  });

  const body = `
    <rect x="28" y="24" width="12" height="12" rx="2.5" fill="${t.squares[3]}"/>
    <text x="50" y="35" font-size="13" font-weight="700" fill="${t.muted}" letter-spacing="0.8">${esc(heading)}</text>
    ${data.isSample ? sampleBadge(width - 28, 19, mode) : ''}
    <line x1="28" y1="49" x2="${width - 28}" y2="49" stroke="${t.border}" stroke-width="1"/>
    ${gridMarkup}
    ${legendMarkup}
    <text x="${lx}" y="274" font-size="11.5" fill="${t.muted}">each square = 1%</text>
  `;

  return wrapSvg({
    width,
    height,
    title: 'Top Languages',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 6. STREAK CARD (1280 x 296) ──────────────────────────────────────────────
async function renderStreak(mode, data) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 296;
  const heading = 'CONTRIBUTION STREAK // 365 DAYS';

  const weeks = data.calendar.weeks.slice(-53);
  const longestStart = data.streaks.longest.start;
  const longestEnd = data.streaks.longest.end;

  const cell = 13;
  const gap = 3;
  const step = cell + gap;
  const gridX0 = 36;
  const gridY0 = 96;

  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  let gridMarkup = '';
  let streakIndex = 0;

  weeks.forEach((week, wi) => {
    (week.contributionDays || []).forEach((day, di) => {
      const x = gridX0 + wi * step;
      const y = gridY0 + di * step;
      const lvl = levelMap[day.contributionLevel] ?? (day.contributionCount > 0 ? 1 : 0);
      const fill = t.squares[lvl];
      const inLongest =
        longestStart &&
        longestEnd &&
        day.date >= longestStart &&
        day.date <= longestEnd &&
        day.contributionCount > 0;

      const baseDelay = (wi * 0.015 + di * 0.006).toFixed(3);
      gridMarkup += `<rect class="calq" style="animation-delay:${baseDelay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.6" fill="${fill}"/>`;

      if (inLongest) {
        const sDelay = (0.95 + streakIndex * 0.075).toFixed(3);
        streakIndex++;
        gridMarkup += `<rect class="strq" style="animation-delay:${sDelay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.6" fill="${t.accent}" stroke="${t.text}" stroke-width="1.2"/>`;
      }
    });
  });

  // Right metrics panel
  const panelX = 918;
  const totalStr = data.calendar.totalContributions.toLocaleString('en-US');
  const curStr = `${data.streaks.current.count} days`;
  const curDates = formatDateRange(data.streaks.current.start, data.streaks.current.end);
  const longStr = `${data.streaks.longest.count} days`;
  const longDates = formatDateRange(data.streaks.longest.start, data.streaks.longest.end);

  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let monthMarkup = '';
  let lastMonth = -1;
  weeks.forEach((week, wi) => {
    const first = week.contributionDays?.[0];
    if (!first) return;
    const m = Number(first.date.split('-')[1]) - 1;
    if (m !== lastMonth && wi < weeks.length - 1) {
      lastMonth = m;
      monthMarkup += `<text x="${gridX0 + wi * step}" y="${gridY0 - 12}" font-size="11" fill="${t.muted}">${monthLabels[m]}</text>`;
    }
  });

  const textSample =
    heading +
    'SAMPLE DATA Less More Total contributions Current streak Longest streak highlighted' +
    `${totalStr}${curStr}${curDates}${longStr}${longDates}` +
    monthLabels.join('');
  const fontCss = await buildFontCss(textSample);

  const css = `
    .calq {
      transform-box: fill-box;
      transform-origin: center;
      animation: calIn 9.5s ease infinite;
    }
    @keyframes calIn {
      0%, 2% { opacity: 0.08; transform: scale(0.4); }
      14%, 76% { opacity: 1; transform: scale(1); }
      88%, 100% { opacity: 0.08; transform: scale(0.4); }
    }
    .strq {
      transform-box: fill-box;
      transform-origin: center;
      animation: streakGlow 9.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes streakGlow {
      0%, 14% { opacity: 0; transform: scale(0.5); }
      24%, 76% { opacity: 1; transform: scale(1); }
      88%, 100% { opacity: 0; transform: scale(0.5); }
    }
  `;

  const body = `
    <rect x="36" y="26" width="12" height="12" rx="2.5" fill="${t.squares[4]}"/>
    <text x="58" y="37" font-size="13.5" font-weight="700" fill="${t.muted}" letter-spacing="0.8">${esc(heading)}</text>
    ${data.isSample ? sampleBadge(width - 36, 20, mode) : ''}
    <line x1="36" y1="52" x2="${width - 36}" y2="52" stroke="${t.border}" stroke-width="1"/>

    ${monthMarkup}
    ${gridMarkup}

    <g transform="translate(${gridX0}, 238)">
      <rect x="0" y="-9" width="10" height="10" rx="2" fill="${t.accent}" stroke="${t.text}" stroke-width="1"/>
      <text x="16" y="0" font-size="11.5" fill="${t.muted}">Longest streak highlighted</text>
      <text x="698" y="0" font-size="11" fill="${t.muted}">Less</text>
      ${t.squares.map((sq, i) => `<rect x="${734 + i * 16}" y="-9" width="12" height="12" rx="2.2" fill="${sq}"/>`).join('')}
      <text x="822" y="0" font-size="11" fill="${t.muted}">More</text>
    </g>

    <line x1="${panelX - 24}" y1="74" x2="${panelX - 24}" y2="256" stroke="${t.border}" stroke-width="1"/>

    <g transform="translate(${panelX}, 94)">
      <text x="0" y="0" font-size="11.5" font-weight="700" fill="${t.muted}">TOTAL CONTRIBUTIONS</text>
      <text x="0" y="29" font-size="28" font-weight="700" fill="${t.text}">${esc(totalStr)}</text>

      <text x="0" y="68" font-size="11.5" font-weight="700" fill="${t.muted}">CURRENT STREAK</text>
      <text x="0" y="95" font-size="24" font-weight="700" fill="${t.text}">${esc(curStr)}</text>
      <text x="148" y="94" font-size="12" fill="${t.muted}">${esc(curDates)}</text>

      <text x="0" y="132" font-size="11.5" font-weight="700" fill="${t.muted}">LONGEST STREAK</text>
      <text x="0" y="159" font-size="24" font-weight="700" fill="${t.accent}">${esc(longStr)}</text>
      <text x="148" y="158" font-size="12" fill="${t.muted}">${esc(longDates)}</text>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    title: 'Contribution Calendar and Streak',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 7a. PROJECTS HEADING CARD (1280 x 68) ────────────────────────────────────
async function renderProjectsHeading(mode) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 68;
  const leftText = 'projects';
  const rightText = 'gh repo list --pinned';
  const fontCss = await buildFontCss(leftText + rightText);

  const css = `
    .pdot {
      animation: dotWave 10s ease infinite;
    }
    @keyframes dotWave {
      0%, 100% { opacity: 0.45; }
      50% { opacity: 1; }
    }
  `;

  const dots = t.squares
    .map(
      (sq, i) =>
        `<rect class="pdot" style="animation-delay:${(i * 0.2).toFixed(1)}s" x="${36 + i * 16}" y="28" width="11" height="11" rx="2.5" fill="${sq}"/>`
    )
    .join('');

  const body = `
    ${dots}
    <text x="128" y="39" font-size="14" font-weight="700" fill="${t.text}" letter-spacing="1">${esc(leftText)}</text>
    <text x="${width - 36}" y="38" text-anchor="end" font-size="12" fill="${t.muted}">${esc(rightText)}</text>
  `;

  return wrapSvg({
    width,
    height,
    title: 'Selected Projects',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 7b. PROJECT CARD (half width: 630 x 176) ─────────────────────────────────
async function renderProject(mode, project, index) {
  const t = config.theme[mode];
  const width = 630;
  const height = 176;
  const lines = wrapText(project.description, 56, 2);
  const tags = (project.tags || []).slice(0, 3);

  const textSample = `${project.name}${lines.join('')}${project.language}${tags.join('')}↗`;
  const fontCss = await buildFontCss(textSample);

  const css = `
    .cardIn {
      animation: cardReveal 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes cardReveal {
      0%, 2% { opacity: 0; transform: translateY(6px); }
      10%, 86% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(-4px); }
    }
    .pInd {
      animation: indPulse 3.6s ease-in-out infinite;
    }
    @keyframes indPulse {
      0%, 100% { opacity: 0.35; }
      50% { opacity: 1; }
    }
  `;

  const delay = (index * 0.16).toFixed(2);
  const barColors = [t.squares[4], t.squares[3], t.squares[2], t.squares[1]];
  const accentColor = barColors[index % barColors.length];

  let tagX = 28;
  const tagMarkup = tags
    .map((tag) => {
      const tw = Math.max(58, tag.length * 7.6 + 20);
      const markup = `
        <rect x="${tagX}" y="128" width="${tw.toFixed(1)}" height="24" rx="5" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="${(tagX + tw / 2).toFixed(1)}" y="144" text-anchor="middle" font-size="11.5" font-weight="700" fill="${t.muted}">${esc(tag)}</text>
      `;
      tagX += tw + 10;
      return markup;
    })
    .join('');

  const langDotColor =
    project.language === 'TypeScript'
      ? t.squares[4]
      : project.language === 'Python'
        ? t.squares[3]
        : t.squares[2];

  const body = `
    <g class="cardIn" style="animation-delay:${delay}s">
      <rect x="28" y="26" width="12" height="12" rx="2.5" fill="${accentColor}"/>
      <text x="50" y="38" font-size="18.5" font-weight="700" fill="${t.text}">${esc(project.name)}</text>
      <g transform="translate(${width - 66}, 24)">
        <rect class="pInd" style="animation-delay:0s" x="0" y="0" width="6" height="6" rx="1.5" fill="${t.squares[4]}"/>
        <rect class="pInd" style="animation-delay:0.4s" x="8" y="0" width="6" height="6" rx="1.5" fill="${t.squares[2]}"/>
        <rect class="pInd" style="animation-delay:0.8s" x="0" y="8" width="6" height="6" rx="1.5" fill="${t.squares[1]}"/>
        <rect class="pInd" style="animation-delay:1.2s" x="8" y="8" width="6" height="6" rx="1.5" fill="${t.squares[3]}"/>
      </g>
      <text x="${width - 28}" y="38" text-anchor="end" font-size="16" font-weight="700" fill="${t.accent}">↗</text>

      ${lines
        .map(
          (line, li) =>
            `<text x="28" y="${69 + li * 22}" font-size="13.5" fill="${t.muted}">${esc(line)}</text>`
        )
        .join('')}

      ${tagMarkup}

      <g transform="translate(${width - 28}, 144)">
        <rect x="${-(project.language.length * 7.8 + 18)}" y="-10" width="10" height="10" rx="2.5" fill="${langDotColor}"/>
        <text x="0" y="0" text-anchor="end" font-size="12.5" font-weight="700" fill="${t.text}">${esc(project.language)}</text>
      </g>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    title: `${project.name} — ${project.description}`,
    mode,
    fontCss,
    css,
    body,
  });
}

// ── 8. LINK BUTTON CARD (readme-aura pill style: 300 x 84) ───────────────────
async function renderLink(mode, link, index) {
  const t = config.theme[mode];
  const width = 300;
  const height = 84;
  const rx = height / 2;
  const border = 3;
  const innerBg = mode === 'dark' ? '#111111' : t.card;
  const innerFg = mode === 'dark' ? '#FBF3EC' : t.text;
  const glowColor = mode === 'dark' ? '#FF5A5E' : '#E1141A';

  const label = link.label;
  const fontCss = await buildFontCss(label);

  // Measure icon + text group to center them cleanly inside the pill
  const iconSize = 34;
  const gap = 14;
  const estTextW = label.length * 13.8;
  const groupW = iconSize + gap + estTextW;
  const startX = (width - groupW) / 2;
  const iconX = startX;
  const iconY = (height - iconSize) / 2;
  const textX = startX + iconSize + gap;
  const textY = height / 2 + 8;

  const isDark = mode === 'dark';

  let iconMarkup;
  if (link.icon === 'logo') {
    const logoRel = config.avatar?.[mode] || config.avatar?.light;
    const logoPath = path.join(ROOT_DIR, logoRel);
    const pngBuf = await sharp(logoPath)
      .resize(128, 128, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    iconMarkup = `<image href="data:image/png;base64,${pngBuf.toString('base64')}" x="${iconX.toFixed(1)}" y="${iconY.toFixed(1)}" width="${iconSize}" height="${iconSize}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    iconMarkup = getIconMarkup(link.icon, iconSize, iconX, iconY, isDark ? glowColor : t.accent);
  }
  const stops = isDark
    ? [
        ['0%', '#ffffff'],
        ['12%', '#140A0B'],
        ['48%', '#eeeeee'],
        ['60%', '#FF5A5E'],
        ['78%', '#140A0B'],
        ['100%', '#666666'],
      ]
    : [
        ['0%', '#1E0B0C'],
        ['14%', '#FBF3EC'],
        ['48%', '#C9B2AC'],
        ['60%', '#E1141A'],
        ['78%', '#FBF3EC'],
        ['100%', '#8A6F6B'],
      ];

  const defs = `
    <clipPath id="pillClip">
      <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${rx - 1}"/>
    </clipPath>
    <linearGradient id="auraGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      ${stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('')}
    </linearGradient>
    <radialGradient id="iconAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${glowColor}" stop-opacity="${isDark ? '0.42' : '0.20'}"/>
      <stop offset="100%" stop-color="${glowColor}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="innerSheen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="${isDark ? '0.09' : '0.45'}"/>
      <stop offset="45%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="${isDark ? '0.22' : '0.04'}"/>
    </linearGradient>
  `;

  const delay = (index * -1.4).toFixed(2);
  const css = `
    .auraRing {
      transform-origin: ${width / 2}px ${height / 2}px;
      animation: auraSpin 7s linear infinite;
      animation-delay: ${delay}s;
    }
    @keyframes auraSpin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .auraRing {
        animation: none !important;
        transform: rotate(22deg);
      }
    }
  `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${link.label} (${link.handle})`)}">
  <title>${esc(`${link.label} (${link.handle})`)}</title>
  <defs>
    ${defs}
  </defs>
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${css}
  </style>
  <g clip-path="url(#pillClip)">
    <rect class="auraRing" x="-40" y="-150" width="${width + 80}" height="${height + 300}" fill="url(#auraGrad)"/>
  </g>
  <rect x="${border}" y="${border}" width="${width - border * 2}" height="${height - border * 2}" rx="${rx - border}" fill="${innerBg}"/>
  <rect x="${border}" y="${border}" width="${width - border * 2}" height="${height - border * 2}" rx="${rx - border}" fill="url(#innerSheen)" stroke="${isDark ? '#ffffff' : '#1E0B0C'}" stroke-opacity="${isDark ? '0.14' : '0.08'}" stroke-width="1"/>
  <circle cx="${(iconX + iconSize / 2).toFixed(1)}" cy="${(height / 2).toFixed(1)}" r="29" fill="url(#iconAura)"/>
  ${iconMarkup}
  <text x="${textX.toFixed(1)}" y="${textY}" font-size="22" font-weight="700" fill="${innerFg}" letter-spacing="-0.4">${esc(label)}</text>
</svg>
`;
}

// ── 9. FOOTER CARD (1280 x 96) ───────────────────────────────────────────────
async function renderFooter(mode) {
  const t = config.theme[mode];
  const width = 1280;
  const height = 96;
  const leftText = '$ git push origin main';
  const doneText = 'Everything up-to-date';
  const fontCss = await buildFontCss(leftText + doneText);

  const count = 36;
  const cell = 13;
  const gap = 5;
  const step = cell + gap;
  const barX0 = 286;
  const barY = 42;

  const css = `
    .fq {
      transform-box: fill-box;
      transform-origin: center;
      animation: footFill 7.5s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes footFill {
      0%, 4% { opacity: 0.12; transform: scale(0.4); }
      18%, 74% { opacity: 1; transform: scale(1); }
      86%, 100% { opacity: 0.12; transform: scale(0.4); }
    }
    .doneMsg {
      animation: doneReveal 7.5s ease infinite;
    }
    @keyframes doneReveal {
      0%, 28% { opacity: 0; transform: translateX(-6px); }
      38%, 74% { opacity: 1; transform: translateX(0); }
      86%, 100% { opacity: 0; }
    }
  `;

  let squares = '';
  for (let i = 0; i < count; i++) {
    const x = barX0 + i * step;
    const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((i + 1) / count) * 4)));
    const delay = (i * 0.055).toFixed(3);
    squares += `<rect x="${x}" y="${barY}" width="${cell}" height="${cell}" rx="2.6" fill="${t.squares[0]}"/>`;
    squares += `<rect class="fq" style="animation-delay:${delay}s" x="${x}" y="${barY}" width="${cell}" height="${cell}" rx="2.6" fill="${t.squares[shadeIdx]}"/>`;
  }

  const body = `
    <text x="36" y="53" font-size="14" font-weight="700" fill="${t.text}">${esc(leftText)}</text>
    ${squares}
    <g class="doneMsg">
      <rect x="${width - 226}" y="42" width="12" height="12" rx="2.5" fill="${t.accent}"/>
      <text x="${width - 206}" y="53" text-anchor="start" font-size="14" font-weight="700" fill="${t.accent}">${esc(doneText)}</text>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    title: 'git push origin main — Everything up-to-date',
    mode,
    fontCss,
    css,
    body,
  });
}

// ── README GENERATOR (dark-only default) ──────────────────────────────────────
function cardImg(baseName, alt, widthAttr) {
  return `<img src="profile/cards/${baseName}-dark.svg" alt="${esc(alt)}" width="${widthAttr}" />`;
}

function buildReadme() {
  const p = config.projects;
  const l = config.links;

  return `<div align="center">

${cardImg('header', `${config.fullName} — ${config.role}`, '100%')}

<br/>

${cardImg('about', 'About — git log graph', '100%')}

<br/>

${cardImg('stack', 'Tech Stack', '100%')}

<br/>

${cardImg('stats', 'GitHub Stats', '49%')}
${cardImg('languages', 'Top Languages', '49%')}

<br/>

${cardImg('streak', 'Contribution Calendar and Streak', '100%')}

<br/>

${cardImg('projects-heading', 'Selected Projects', '100%')}

<a href="${esc(p[0].url)}">${cardImg('project-1', `${p[0].name} — ${p[0].description}`, '49%')}</a><a href="${esc(p[1].url)}">${cardImg('project-2', `${p[1].name} — ${p[1].description}`, '49%')}</a>

<a href="${esc(p[2].url)}">${cardImg('project-3', `${p[2].name} — ${p[2].description}`, '49%')}</a><a href="${esc(p[3].url)}">${cardImg('project-4', `${p[3].name} — ${p[3].description}`, '49%')}</a>

<br/>

<p align="center"><a href="${esc(l[0].url)}">${cardImg('link-1', `${l[0].label} — ${l[0].handle}`, '23%')}</a>&#160;&#160;<a href="${esc(l[1].url)}">${cardImg('link-2', `${l[1].label} — ${l[1].handle}`, '23%')}</a>&#160;&#160;<a href="${esc(l[2].url)}">${cardImg('link-3', `${l[2].label} — ${l[2].handle}`, '23%')}</a>&#160;&#160;<a href="${esc(l[3].url)}">${cardImg('link-4', `${l[3].label} — ${l[3].handle}`, '23%')}</a></p>

<br/>

${cardImg('footer', 'git push origin main — Everything up-to-date', '100%')}

</div>
`;
}

// ── MAIN ─────────────────────────────────────────────────────────────────────
const data = await loadGitHubData();
console.log(
  `[render] Using ${data.isSample ? 'SAMPLE data (run with GITHUB_TOKEN for live data)' : `LIVE GitHub data (${data.fetchedAt})`}`
);

await fs.mkdir(CARDS_DIR, { recursive: true });

// Remove any stale light-theme SVGs
const existing = await fs.readdir(CARDS_DIR);
await Promise.all(
  existing
    .filter((f) => f.endsWith('-light.svg'))
    .map((f) => fs.unlink(path.join(CARDS_DIR, f)))
);

const written = [];
for (const mode of ['dark']) {
  const logoCells = await readLogoGrid(mode);

  const outputs = [
    ['header', await renderHeader(mode, logoCells)],
    ['about', await renderAbout(mode)],
    ['stack', await renderStack(mode)],
    ['stats', await renderStats(mode, data)],
    ['languages', await renderLanguages(mode, data)],
    ['streak', await renderStreak(mode, data)],
    ['projects-heading', await renderProjectsHeading(mode)],
    ...await Promise.all(
      config.projects.slice(0, 4).map(async (proj, i) => [
        `project-${i + 1}`,
        await renderProject(mode, proj, i),
      ])
    ),
    ...await Promise.all(
      config.links.slice(0, 4).map(async (link, i) => [
        `link-${i + 1}`,
        await renderLink(mode, link, i),
      ])
    ),
    ['footer', await renderFooter(mode)],
  ];

  for (const [name, svg] of outputs) {
    const outPath = path.join(CARDS_DIR, `${name}-${mode}.svg`);
    await fs.writeFile(outPath, svg, 'utf8');
    written.push(outPath);
  }
}

await fs.writeFile(README_PATH, buildReadme(), 'utf8');
console.log(`[render] Wrote ${written.length} SVG cards to profile/cards/ and updated README.md.`);
