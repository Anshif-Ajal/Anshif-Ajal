import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const DATA_PATH = path.join(__dirname, "data", "github.json");
const CARDS_DIR = path.join(__dirname, "cards");
const README_PATH = path.join(ROOT, "README.md");

const FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
const CARD_W = 880; // Unified native GitHub desktop width -> crisp & readable on mobile too!

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function fmtBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function fmtShortDate(iso) {
  if (!iso) return "—";
  const dt = new Date(`${iso}T00:00:00Z`);
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${months[dt.getUTCMonth()]} ${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function getIcon(slug) {
  const key = `si${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
  const icon = simpleIcons[key];
  if (icon) return icon;
  for (const val of Object.values(simpleIcons)) {
    if (val && typeof val === "object" && val.slug === slug) return val;
  }
  throw new Error(`simple-icons entry not found for slug: ${slug}`);
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  const used = lines.join(" ").split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(used).join(" ");
  if (remaining) {
    let tail = remaining;
    if (tail.length > maxChars) {
      const cut = tail.slice(0, maxChars - 1);
      const lastSpace = cut.lastIndexOf(" ");
      tail = (lastSpace > 8 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
    }
    if (lines.length < maxLines) lines.push(tail);
  }
  return lines.slice(0, maxLines);
}

function spriteToPaths(rows) {
  const map = new Map();
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === "." || ch === " ") {
        x++;
        continue;
      }
      let len = 1;
      while (x + len < row.length && row[x + len] === ch) len++;
      const list = map.get(ch) || [];
      list.push(`M${x} ${y}h${len}v1h-${len}z`);
      map.set(ch, list);
      x += len;
    }
  }
  const out = new Map();
  for (const [k, v] of map.entries()) out.set(k, v.join(""));
  return out;
}

function renderSprite(sprite, x, y, scale, palette, extraClass = "") {
  const paths = spriteToPaths(sprite);
  const parts = [];
  for (const [ch, d] of paths.entries()) {
    const fill = palette[ch];
    if (!fill) continue;
    parts.push(`<path d="${d}" fill="${fill}" shape-rendering="crispEdges" />`);
  }
  const cls = extraClass ? ` class="${extraClass}"` : "";
  return `<g${cls} transform="translate(${x} ${y}) scale(${scale})">${parts.join("")}</g>`;
}

const CAT_SIT_A = [
  "..B.......B...",
  ".BSB.....BSB..",
  ".BBBBBBBBBBB..",
  ".BBBBBBBBBBB..",
  ".BBEEBBBEEBB..",
  ".BBBBBBBBBBB..",
  "..BBBBBBBBB...",
  "...BBBBBBB....",
  "..BBBBBBBBB...",
  "..BBBBBBBBB.B.",
  ".BBBBBBBBBB.B.",
  ".BBBBBBBBBB.B.",
  ".BBBBBBBBBBB..",
  "..BBBBBBBBBB..",
];

const CAT_SIT_B = [
  ".B........B...",
  ".BSB.....BSB..",
  ".BBBBBBBBBBB..",
  ".BBBBBBBBBBB..",
  ".BBSSBBBSSBB..",
  ".BBBBBBBBBBB..",
  "..BBBBBBBBB...",
  "...BBBBBBB....",
  "..BBBBBBBBB...",
  "..BBBBBBBBB...",
  ".BBBBBBBBBBB..",
  ".BBBBBBBBBBBB.",
  ".BBBBBBBBBBB..",
  "..BBBBBBBBBB..",
];

const CAT_CROUCH = [
  "...........B.B..",
  "..........BSBSB.",
  "..........BBBBB.",
  "B.........BBEBE.",
  ".B...BBBBBBBBBB.",
  "..BBBBBBBBBBBBB.",
  "...BBBBBBBBBBB..",
  "...BB.BB...BB.B.",
];

const CAT_STRETCH_A = [
  ".............B.B..",
  "............BSBSB.",
  "B...........BBBBB.",
  ".B.........BBBEBE.",
  "..B...BBBBBBBBBBB.",
  "...BBBBBBBBBBBBB..",
  "...BBB..BBBBBBB...",
  "..BB......BB..BBB.",
];

const CAT_STRETCH_B = [
  ".B...........B.B..",
  "..B.........BSBSB.",
  "...B........BBBBB.",
  "....B......BBBSSS.",
  ".....BBBBBBBBBBBB.",
  "....BBBBBBBBBBBB..",
  "...BB..BBBBBBBB...",
  "..BB.....BB...BB..",
];

const CAT_PEEK_A = [
  "..B.......B..",
  ".BSB.....BSB.",
  ".BBBBBBBBBBB.",
  ".BBEEBBBEEBB.",
  ".BBBBBBBBBBB.",
  "..BBBBBBBBB..",
];

const CAT_PEEK_B = [
  "..B.......B..",
  ".BSB.....BSB.",
  ".BBBBBBBBBBB.",
  ".BBSSBBBSSBB.",
  ".BBBBBBBBBBB.",
  "..BBBBBBBBB..",
];

const CAT_ROOMBA_A = [
  "..........B...B..",
  ".B.......BSB.BSB.",
  ".B.......BBBBBBB.",
  ".B.......BEBBBEB.",
  ".B.......BBBBBBB.",
  ".BB..BBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "...BBBBBBBBBBB...",
];

const CAT_ROOMBA_B = [
  "..........B...B..",
  ".B.......BSB.BSB.",
  "B........BBBBBBB.",
  "B........BSBBBSB.",
  ".B.......BBBBBBB.",
  ".BB..BBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "..BBBBBBBBBBBBB..",
  "...BBBBBBBBBBB...",
];

const STENCIL_PATHS = {
  A: {
    d: "M34 0H66L100 100H73L66 76H34L27 100H0Z M41 54H59L50 22Z",
    width: 100,
    rule: "evenodd",
  },
  N: {
    d: "M0 0H28L72 62V0H100V100H72L28 38V100H0Z",
    width: 100,
  },
  S: {
    d: "M12 0H94V24H28V38H88Q100 38 100 50V86Q100 100 86 100H0V76H72V62H12Q0 62 0 50V14Q0 0 12 0Z",
    width: 100,
  },
  H: {
    d: "M0 0H28V38H72V0H100V100H72V62H28V100H0Z",
    width: 100,
  },
  I: {
    d: "M0 0H36V100H0Z",
    width: 36,
  },
  F: {
    d: "M0 0H90V24H28V40H78V62H28V100H0Z",
    width: 90,
  },
};

function renderStencilWordmark(word, x, y, scale, inkFill, bgCut, accentFill) {
  const gap = 22;
  let cx = 0;
  const groups = [];
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    const g = STENCIL_PATHS[ch];
    if (!g) {
      cx += 44;
      continue;
    }
    const rule = g.rule ? ` fill-rule="${g.rule}"` : "";
    groups.push(
      `<g class="st-glyph anim" style="animation-delay:${(i * 0.14).toFixed(2)}s" transform="translate(${cx} 0)">` +
        `<path d="${g.d}" fill="${inkFill}"${rule} />` +
      `</g>`
    );
    cx += g.width + gap;
  }
  const totalW = cx - gap;
  return `
    <g transform="translate(${x} ${y}) scale(${scale})">
      ${groups.join("")}
      <rect x="-4" y="48.5" width="${totalW + 8}" height="5" fill="${bgCut}" />
      <rect class="blink-block anim" x="${totalW + 18}" y="76" width="24" height="24" fill="${accentFill}" />
    </g>
  `;
}

async function buildHalftonePortrait(config) {
  const avatarFile = path.join(ROOT, config.owner.avatarPath);
  const grid = config.avatar?.grid ?? 54;
  const cropScale = config.avatar?.cropScale ?? 0.96;
  const offsetY = config.avatar?.offsetY ?? 0.0;
  const contrast = config.avatar?.contrast ?? 1.08;
  const gamma = config.avatar?.gamma ?? 0.9;

  const meta = await sharp(avatarFile).metadata();
  const baseSide = Math.min(meta.width, meta.height);
  const side = Math.round(baseSide * cropScale);
  const left = Math.max(0, Math.round((meta.width - side) / 2));
  const top = Math.max(
    0,
    Math.min(meta.height - side, Math.round((meta.height - side) / 2 + side * offsetY))
  );

  const { data } = await sharp(avatarFile)
    .extract({ left, top, width: side, height: side })
    .resize(grid, grid, { fit: "cover", kernel: "lanczos3" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const borderSamples = [];
  for (let i = 0; i < grid; i++) {
    borderSamples.push(data[i]);
    if (i < Math.floor(grid * 0.55)) {
      borderSamples.push(data[i * grid]);
      borderSamples.push(data[i * grid + (grid - 1)]);
    }
  }
  borderSamples.sort((a, b) => a - b);
  const bgLum = borderSamples[Math.floor(borderSamples.length / 2)];

  const isBg = new Uint8Array(grid * grid);
  const queue = [];
  const tryEnqueue = (x, y, refLum) => {
    if (x < 0 || x >= grid || y < 0 || y >= grid) return;
    const idx = y * grid + x;
    if (isBg[idx]) return;
    const lum = data[idx];
    if (Math.abs(lum - bgLum) <= 30 && Math.abs(lum - refLum) <= 6) {
      isBg[idx] = 1;
      queue.push(idx);
    }
  };
  for (let x = 0; x < grid; x++) tryEnqueue(x, 0, data[x]);
  for (let y = 0; y < Math.floor(grid * 0.92); y++) {
    tryEnqueue(0, y, data[y * grid]);
    tryEnqueue(grid - 1, y, data[y * grid + (grid - 1)]);
  }
  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % grid;
    const y = Math.floor(idx / grid);
    const refLum = data[idx];
    tryEnqueue(x + 1, y, refLum);
    tryEnqueue(x - 1, y, refLum);
    tryEnqueue(x, y + 1, refLum);
    tryEnqueue(x, y - 1, refLum);
  }

  const visited = new Uint8Array(grid * grid);
  const comps = [];
  for (let i = 0; i < grid * grid; i++) {
    if (isBg[i] || visited[i]) continue;
    const comp = [];
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop();
      comp.push(cur);
      const cx = cur % grid;
      const cy = Math.floor(cur / grid);
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) continue;
        const nIdx = ny * grid + nx;
        if (!isBg[nIdx] && !visited[nIdx]) {
          visited[nIdx] = 1;
          stack.push(nIdx);
        }
      }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  for (let c = 1; c < comps.length; c++) {
    for (const idx of comps[c]) isBg[idx] = 1;
  }

  const subjLums = [];
  for (let i = 0; i < grid * grid; i++) {
    if (!isBg[i]) subjLums.push(data[i]);
  }
  subjLums.sort((a, b) => a - b);
  const pLow = subjLums[Math.floor(subjLums.length * 0.03)] ?? 10;
  const pHigh = subjLums[Math.floor(subjLums.length * 0.98)] ?? 240;
  const span = Math.max(40, pHigh - pLow);

  const lums = new Float32Array(grid * grid);
  for (let i = 0; i < grid * grid; i++) {
    if (isBg[i]) {
      lums[i] = -1;
      continue;
    }
    let lum = Math.max(0, Math.min(1, (data[i] - pLow) / span));
    lum = Math.pow(lum, gamma);
    lum = Math.max(0, Math.min(1, (lum - 0.5) * contrast + 0.5));
    lums[i] = lum;
  }

  return { grid, lums };
}

function renderHalftoneCircles(portrait, fx, fy, frameSize, mode, theme) {
  const { grid, lums } = portrait;
  const cell = frameSize / grid;
  const maxR = cell * 0.49;
  const circles = [];
  const bgGuide = [];

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const idx = y * grid + x;
      const cx = (fx + (x + 0.5) * cell).toFixed(1);
      const cy = (fy + (y + 0.5) * cell).toFixed(1);
      const lum = lums[idx];

      if (lum < 0) {
        if (x % 2 === 0 && y % 2 === 0) {
          bgGuide.push(`<circle cx="${cx}" cy="${cy}" r="0.55" />`);
        }
        continue;
      }

      const weight = mode === "dark" ? lum : 1 - lum;
      const r = Math.sqrt(weight) * maxR;
      if (r < 0.45) continue;
      circles.push(`<circle cx="${cx}" cy="${cy}" r="${r.toFixed(2)}" />`);
    }
  }

  return `
    <g fill="${theme.dotGrid}">${bgGuide.join("")}</g>
    <g fill="${theme.ink}">${circles.join("")}</g>
  `;
}

function sprocketStripVertical(x, yStart, yEnd, step, fill, stroke) {
  const holes = [];
  for (let y = yStart; y <= yEnd; y += step) {
    holes.push(`<rect x="${x}" y="${y}" width="8" height="14" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="1" />`);
  }
  return holes.join("");
}

function sprocketStripHorizontal(y, xStart, xEnd, step, fill, stroke) {
  const holes = [];
  for (let x = xStart; x <= xEnd; x += step) {
    holes.push(`<rect x="${x}" y="${y}" width="14" height="8" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="1" />`);
  }
  return holes.join("");
}

function chamferPolygon(x, y, w, h, cut = 9) {
  return `${x},${y} ${x + w - cut},${y} ${x + w},${y + cut} ${x + w},${y + h} ${x},${y + h}`;
}

function svgShell(width, height, theme, title, extraCss, body, withDots = true) {
  const dotPattern = withDots
    ? `
    <defs>
      <pattern id="draft-dots" width="16" height="16" patternUnits="userSpaceOnUse">
        <circle cx="8" cy="8" r="0.8" fill="${theme.dotGrid}" />
      </pattern>
    </defs>
    <rect x="1" y="1" width="${width - 2}" height="${height - 2}" fill="url(#draft-dots)" />`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    .mono { font-family: ${FONT_MONO}; }
    .num { font-family: ${FONT_MONO}; font-variant-numeric: tabular-nums; }
    .muted { fill: ${theme.muted}; }
    .dim { fill: ${theme.dim}; }
    .ink { fill: ${theme.ink}; }
    .ink-soft { fill: ${theme.inkSoft}; }
    .accent { fill: ${theme.accent}; }
    .frame-a { opacity: 1; }
    .frame-b { opacity: 0; }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) {
      .anim, .anim * { animation: none !important; transition: none !important; }
      .frame-b { display: none !important; }
      .frame-a { opacity: 1 !important; }
      .blink-block { opacity: 1 !important; }
      .laser-scan, .shutter-sweep { display: none !important; }
      .roomba-ride { transform: translateX(396px) !important; }
      .roomba-flip { transform: scaleX(1) !important; }
      .roomba-bonk-r, .roomba-bonk-l { display: none !important; }
    }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="${theme.bg}" stroke="${theme.grid}" stroke-width="1" />
  ${dotPattern}
  ${body}
</svg>
`;
}

function renderHero(config, data, mode, portrait) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 374;
  const frameSize = 266;
  const fx = 46;
  const fy = 62;

  const halftoneSvg = renderHalftoneCircles(portrait, fx, fy, frameSize, mode, t);
  const sprockets = sprocketStripVertical(11, 52, 338, 28, t.bg, t.grid);
  const wordmark = renderStencilWordmark(
    config.owner.headerName.toUpperCase(),
    360,
    98,
    0.72,
    t.ink,
    t.bg,
    t.accent
  );

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const catA = renderSprite(CAT_SIT_A, 788, 263, 3.6, catPalette, "frame-a anim");
  const catB = renderSprite(CAT_SIT_B, 788, 263, 3.6, catPalette, "frame-b anim");

  const extraCss = `
    .st-glyph { animation: glyphBreath 6.5s ease-in-out infinite; }
    @keyframes glyphBreath { 0%, 100% { opacity: 1; } 50% { opacity: 0.86; } }
    .blink-block { animation: blkBlink 1.1s steps(1, end) infinite; }
    @keyframes blkBlink { 0%, 54% { opacity: 1; } 55%, 100% { opacity: 0; } }
    .shutter-sweep { animation: shutterPass 5.6s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
    @keyframes shutterPass {
      0% { transform: translateX(0px); opacity: 0; }
      8% { opacity: 0.85; }
      88% { opacity: 0.85; }
      100% { transform: translateX(${frameSize}px); opacity: 0; }
    }
    .frame-a { animation: catBlinkA 5s steps(1, end) infinite; }
    .frame-b { animation: catBlinkB 5s steps(1, end) infinite; }
    @keyframes catBlinkA { 0%, 84% { opacity: 1; } 85%, 94% { opacity: 0; } 95%, 100% { opacity: 1; } }
    @keyframes catBlinkB { 0%, 84% { opacity: 0; } 85%, 94% { opacity: 1; } 95%, 100% { opacity: 0; } }
  `;

  const body = `
    <defs>
      <clipPath id="halftone-clip">
        <rect x="${fx}" y="${fy}" width="${frameSize}" height="${frameSize}" />
      </clipPath>
    </defs>

    <rect x="1" y="1" width="29" height="${H - 2}" fill="${t.surface}" />
    <line x1="30" y1="0" x2="30" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    ${sprockets}

    <line x1="30" y1="40" x2="${W}" y2="40" stroke="${t.grid}" stroke-width="1" />
    <rect x="46" y="16" width="8" height="8" fill="${t.accent}" />
    <text class="mono ink" x="62" y="25" font-size="11.5" font-weight="700" letter-spacing="1.4">DARKROOM // 36A</text>
    <text class="mono muted" x="${W - 24}" y="25" font-size="11" letter-spacing="1.3" text-anchor="end">@${esc(config.owner.username.toUpperCase())}</text>

    <line x1="330" y1="40" x2="330" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    <line x1="330" y1="40" x2="330" y2="112" stroke="${t.accent}" stroke-width="2" />
    <rect x="327" y="110" width="6" height="6" fill="${t.accent}" />

    <rect x="${fx}" y="${fy}" width="${frameSize}" height="${frameSize}" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
    <path d="M${fx} ${fy + 16}V${fy}H${fx + 16}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx + frameSize - 16} ${fy}H${fx + frameSize}V${fy + 16}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx} ${fy + frameSize - 16}V${fy + frameSize}H${fx + 16}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx + frameSize - 16} ${fy + frameSize}H${fx + frameSize}V${fy + frameSize - 16}" fill="none" stroke="${t.accent}" stroke-width="1.5" />

    <g clip-path="url(#halftone-clip)">
      ${halftoneSvg}
      <line class="shutter-sweep anim" x1="${fx}" y1="${fy}" x2="${fx}" y2="${fy + frameSize}" stroke="${t.accent}" stroke-width="2" />
    </g>

    <text class="mono dim" x="${fx}" y="352" font-size="10.5" letter-spacing="1">SILVER 54x54</text>
    <text class="mono dim" x="${fx + frameSize}" y="352" font-size="10.5" letter-spacing="1" text-anchor="end">POS / ${mode.toUpperCase()}</text>

    <text class="mono accent" x="360" y="76" font-size="12" font-weight="700" letter-spacing="1.6">PLATE 00</text>
    <text class="mono dim" x="442" y="76" font-size="12" letter-spacing="1.4">/ IDENTITY</text>
    <line x1="552" y1="72" x2="${W - 24}" y2="72" stroke="${t.grid}" stroke-width="1" />

    ${wordmark}

    <line x1="360" y1="190" x2="496" y2="190" stroke="${t.accent}" stroke-width="2" />
    <line x1="496" y1="190" x2="${W - 24}" y2="190" stroke="${t.grid}" stroke-width="1" />

    <text class="mono ink" x="360" y="226" font-size="21" font-weight="700" letter-spacing="0.6">${esc(config.owner.fullName)}</text>
    <text class="mono ink-soft" x="360" y="256" font-size="14.5">${esc(config.owner.role)}</text>
    <text class="mono muted" x="360" y="284" font-size="12.5" letter-spacing="1.2">${esc(config.owner.location.toUpperCase())}</text>

    ${catA}
    ${catB}

    <line x1="330" y1="313" x2="${W}" y2="313" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="360" y="349" font-size="11" letter-spacing="1">EST.</text>
    <text class="num ink" x="398" y="349" font-size="12.5" font-weight="700">${esc(config.owner.since)}</text>
    <line x1="452" y1="332" x2="452" y2="358" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="472" y="349" font-size="11" letter-spacing="1">TZ</text>
    <text class="num ink" x="498" y="349" font-size="12.5" font-weight="700">${esc(config.owner.timezone)}</text>
    <line x1="590" y1="332" x2="590" y2="358" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="610" y="349" font-size="11" letter-spacing="1">REPOS</text>
    <text class="num ink" x="664" y="349" font-size="12.5" font-weight="700">${String(data.stats.repos).padStart(2, "0")}</text>
    <line x1="704" y1="332" x2="704" y2="358" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="724" y="349" font-size="11" letter-spacing="1">52W</text>
    <text class="num accent" x="764" y="349" font-size="12.5" font-weight="700">${fmtNum(data.calendar.totalContributions)}</text>
  `;

  return svgShell(W, H, t, `${config.owner.fullName} — Darkroom contact sheet hero`, extraCss, body);
}

function renderChangelog(config, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const headerH = 48;
  const rowH = 68;
  const H = headerH + config.changelog.length * rowH;

  const extraCss = `
    .iris-ring { transform-box: fill-box; transform-origin: center; animation: irisSpin 14s linear infinite; }
    @keyframes irisSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .active-flash { animation: rowFlash 8s steps(1, end) infinite; }
    @keyframes rowFlash {
      0%, 24.9% { transform: translateY(0px); }
      25%, 49.9% { transform: translateY(${rowH}px); }
      50%, 74.9% { transform: translateY(${rowH * 2}px); }
      75%, 100% { transform: translateY(${rowH * 3}px); }
    }
  `;

  const rows = config.changelog
    .map((item, i) => {
      const yTop = headerH + i * rowH;
      const yMid = yTop + rowH / 2;
      const rule =
        i > 0
          ? `<line x1="94" y1="${yTop}" x2="${W - 24}" y2="${yTop}" stroke="${t.grid}" stroke-width="1" />`
          : "";
      const tagIsFeat = item.tag === "feat";
      const plateNum = String(i + 1).padStart(2, "0");
      const lines = wrapText(item.message, 56, 2);
      const textSvg = lines
        .map((ln, li) => {
          const ly = lines.length === 1 ? yMid + 5 : yMid - 5 + li * 19;
          return `<text class="mono ink" x="164" y="${ly}" font-size="14">${esc(ln)}</text>`;
        })
        .join("");

      return `
        ${rule}
        <text class="num dim" x="24" y="${yMid + 4}" font-size="11.5">P.${plateNum}</text>
        <rect x="70" y="${yMid - 6}" width="12" height="12" transform="rotate(45 76 ${yMid})" fill="${tagIsFeat ? t.accent : t.surface}" stroke="${tagIsFeat ? t.accent : t.borderStrong}" stroke-width="1.2" />
        <text class="num muted" x="102" y="${yMid + 4}" font-size="12.5" font-weight="700">${esc(item.date)}</text>
        ${textSvg}
        <rect x="${W - 92}" y="${yMid - 12}" width="68" height="24" fill="${tagIsFeat ? t.accentSoft : t.tile}" stroke="${tagIsFeat ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono" x="${W - 58}" y="${yMid + 4}" font-size="11" font-weight="700" fill="${tagIsFeat ? t.accent : t.muted}" text-anchor="middle" letter-spacing="1">${esc(item.tag.toUpperCase())}</text>
      `;
    })
    .join("");

  const body = `
    <line x1="0" y1="${headerH}" x2="${W}" y2="${headerH}" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="${headerH}" fill="${t.accent}" />
    <text class="mono accent" x="24" y="29" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 01</text>
    <text class="mono ink" x="108" y="29" font-size="12" font-weight="700" letter-spacing="1.5">/ EXPOSURE LOG</text>

    <g transform="translate(${W - 38} 24)">
      <circle cx="0" cy="0" r="11" fill="none" stroke="${t.borderStrong}" stroke-width="1" />
      <g class="iris-ring anim">
        <line x1="0" y1="-11" x2="0" y2="-6" stroke="${t.accent}" stroke-width="1.5" />
        <line x1="11" y1="0" x2="6" y2="0" stroke="${t.muted}" stroke-width="1" />
        <line x1="0" y1="11" x2="0" y2="6" stroke="${t.muted}" stroke-width="1" />
        <line x1="-11" y1="0" x2="-6" y2="0" stroke="${t.muted}" stroke-width="1" />
        <circle cx="0" cy="0" r="3" fill="none" stroke="${t.accent}" stroke-width="1" />
      </g>
    </g>

    <line x1="76" y1="${headerH}" x2="76" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    <rect class="active-flash anim" x="74" y="${headerH + 1}" width="4" height="${rowH - 2}" fill="${t.accent}" opacity="0.9" />
    ${rows}
  `;

  return svgShell(W, H, t, "Exposure log timeline", extraCss, body);
}

function renderArsenal(config, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const cols = 4;
  const rowsCount = 4;
  const gap = 12;
  const padX = 24;
  const startY = 66;
  const gridW = W - padX * 2;
  const tileW = (gridW - gap * (cols - 1)) / cols;
  const tileH = 92;
  const gridH = rowsCount * tileH + (rowsCount - 1) * gap;
  const H = startY + gridH + 24;

  const extraCss = `
    .laser-scan { transform: translateX(-80px); animation: laserSweep 6.4s linear infinite; }
    @keyframes laserSweep {
      0% { transform: translateX(-80px); opacity: 0; }
      6% { opacity: 1; }
      92% { opacity: 1; }
      100% { transform: translateX(${W + 60}px); opacity: 0; }
    }
    .key-icon { animation: keyFlash 6.4s ease-in-out infinite; }
    @keyframes keyFlash { 0%, 70%, 100% { fill: ${t.inkSoft}; } 12% { fill: ${t.accent}; } 28% { fill: ${t.ink}; } }
  `;

  const rowNames = ["A", "B", "C", "D"];
  const tiles = config.stack.slice(0, 16).map((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const icon = getIcon(tool.slug);
    const delay = (0.35 + c * 1.15).toFixed(2);
    const iconSize = 32;
    const iconX = x + (tileW - iconSize) / 2;
    const iconY = y + 22;
    const coord = `${rowNames[r]}${c + 1}`;
    const poly = chamferPolygon(x, y, tileW, tileH, 9);

    return `
      <g>
        <polygon points="${poly}" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
        <line x1="${(x + 1).toFixed(1)}" y1="${(y + tileH - 1.5).toFixed(1)}" x2="${(x + tileW - 1).toFixed(1)}" y2="${(y + tileH - 1.5).toFixed(1)}" stroke="${t.borderStrong}" stroke-width="1.5" />
        <circle cx="${(x + 10).toFixed(1)}" cy="${(y + tileH - 10).toFixed(1)}" r="1.4" fill="${t.dim}" />
        <text class="mono dim" x="${(x + 11).toFixed(1)}" y="${(y + 19).toFixed(1)}" font-size="11" letter-spacing="0.8">${coord}</text>
        <g transform="translate(${iconX.toFixed(1)} ${iconY.toFixed(1)}) scale(${(iconSize / 24).toFixed(4)})">
          <path class="key-icon anim" style="animation-delay:${delay}s" d="${icon.path}" fill="${t.inkSoft}" />
        </g>
        <text class="mono ink-soft" x="${(x + tileW / 2).toFixed(1)}" y="${(y + tileH - 14).toFixed(1)}" font-size="12.5" font-weight="700" text-anchor="middle" letter-spacing="0.8">${esc(tool.name.toUpperCase())}</text>
      </g>
    `;
  });

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const crouchCat = renderSprite(CAT_CROUCH, W - 78, 18, 2.7, catPalette);

  const body = `
    <defs>
      <clipPath id="arsenal-clip"><rect x="${padX}" y="${startY - 6}" width="${gridW}" height="${gridH + 12}" /></clipPath>
    </defs>

    <line x1="0" y1="48" x2="${W}" y2="48" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="48" fill="${t.accent}" />
    <text class="mono accent" x="24" y="29" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 02</text>
    <text class="mono ink" x="108" y="29" font-size="12" font-weight="700" letter-spacing="1.5">/ ARSENAL MATRIX</text>
    <text class="mono dim" x="278" y="29" font-size="11" letter-spacing="1.1">4x4 KEYS</text>
    ${crouchCat}

    ${tiles.join("")}

    <g clip-path="url(#arsenal-clip)">
      <g class="laser-scan anim">
        <rect x="-28" y="${startY - 6}" width="28" height="${gridH + 12}" fill="${t.accent}" opacity="0.06" />
        <rect x="-7" y="${startY - 6}" width="7" height="${gridH + 12}" fill="${t.accent}" opacity="0.16" />
        <line x1="0" y1="${startY - 6}" x2="0" y2="${startY + gridH + 6}" stroke="${t.accent}" stroke-width="2" />
      </g>
    </g>
  `;

  return svgShell(W, H, t, "Chamfered 4x4 tech stack matrix", extraCss, body);
}

function renderTelemetry(config, data, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 338;
  const fetchDate = (data.generatedAt || "").slice(0, 10) || "LIVE";

  const kpis = [
    { label: "CONTRIB / 52W", value: data.calendar.totalContributions, accent: true },
    { label: "PUBLIC REPOS", value: data.stats.repos, accent: false },
    { label: "FOLLOWERS", value: data.stats.followers ?? 0, accent: false },
    { label: "PULL REQUESTS", value: data.stats.prs, accent: false },
    { label: "ISSUES", value: data.stats.issues, accent: false },
    { label: "STARS", value: data.stats.stars, accent: false },
  ];

  const kx0 = 24;
  const ky0 = 60;
  const kgap = 12;
  const kw = (W - kx0 * 2 - kgap * 2) / 3;
  const kh = 68;

  const kpiCells = kpis
    .map((k, i) => {
      const c = i % 3;
      const r = Math.floor(i / 3);
      const x = kx0 + c * (kw + kgap);
      const y = ky0 + r * (kh + kgap);
      return `
        <rect x="${x.toFixed(1)}" y="${y}" width="${kw.toFixed(1)}" height="${kh}" fill="${t.surface}" stroke="${k.accent ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono dim" x="${(x + 14).toFixed(1)}" y="${y + 22}" font-size="11" letter-spacing="1">${k.label}</text>
        <text class="num ${k.accent ? "accent" : "ink"}" x="${(x + 14).toFixed(1)}" y="${y + 56}" font-size="30" font-weight="700">${fmtNum(k.value)}</text>
      `;
    })
    .join("");

  const vel = data.calendar.weeklyVelocity || [];
  const peakVel = Math.max(1, ...vel);
  const peakWeekIdx = vel.indexOf(peakVel);
  const peakWeekStart =
    peakWeekIdx >= 0 ? data.calendar.weeks?.[peakWeekIdx]?.days?.[0]?.date || "" : "";
  const sx0 = 30;
  const sx1 = W - 30;
  const syBase = 302;
  const syTop = 244;
  const stepX = (sx1 - sx0) / Math.max(1, vel.length - 1);

  const stems = vel
    .map((v, i) => {
      const px = sx0 + i * stepX;
      if (v <= 0) {
        return `<circle cx="${px.toFixed(1)}" cy="${syBase}" r="1.6" fill="${t.dim}" />`;
      }
      const py = syBase - (v / peakVel) * (syBase - syTop);
      const isPeak = v === peakVel;
      return `
        <line x1="${px.toFixed(1)}" y1="${syBase}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${isPeak ? t.accent : t.inkSoft}" stroke-width="${isPeak ? 2.5 : 2}" />
        <circle${isPeak ? ' class="peak-pulse anim"' : ""} cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isPeak ? 5 : 3.5}" fill="${t.accent}" />
      `;
    })
    .join("");

  const peakLabel =
    peakVel > 0 && Math.max(...vel, 0) > 0
      ? `PEAK ${peakVel}/W · ${peakWeekStart ? `WK ${fmtShortDate(peakWeekStart)}` : "52W"}`
      : "NO ACTIVE WEEKS";

  const extraCss = `
    .live-dot { animation: liveBeat 2s ease-in-out infinite; }
    @keyframes liveBeat { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
    .peak-pulse { animation: pkPulse 2.4s ease-in-out infinite; }
    @keyframes pkPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
  `;

  const body = `
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="46" fill="${t.accent}" />
    <text class="mono accent" x="24" y="28" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 03</text>
    <text class="mono ink" x="108" y="28" font-size="12" font-weight="700" letter-spacing="1.5">/ LIVE TELEMETRY</text>
    <circle class="live-dot anim" cx="${W - 182}" cy="24" r="3.5" fill="${t.accent}" />
    <text class="num dim" x="${W - 24}" y="28" font-size="11" letter-spacing="0.8" text-anchor="end">PUBLIC · ${esc(fetchDate)}</text>

    ${kpiCells}

    <line x1="0" y1="218" x2="${W}" y2="218" stroke="${t.grid}" stroke-width="1" />
    <text class="mono muted" x="24" y="238" font-size="11" letter-spacing="1.1">52W IMPULSE (ACTUAL)</text>
    <text class="num accent" x="${W - 24}" y="238" font-size="11" font-weight="700" letter-spacing="0.8" text-anchor="end">${esc(peakLabel)}</text>
    <line x1="${sx0}" y1="${syBase}" x2="${sx1}" y2="${syBase}" stroke="${t.grid}" stroke-width="1" />
    ${stems}
    <text class="mono dim" x="${sx0}" y="322" font-size="10" letter-spacing="0.9">52W AGO</text>
    <text class="mono dim" x="${sx1}" y="322" font-size="10" letter-spacing="0.9" text-anchor="end">NOW</text>
  `;

  return svgShell(W, H, t, "Live public GitHub telemetry", extraCss, body);
}

function renderLanguages(config, data, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 304;
  const langs = data.languages.slice(0, 6);
  const ramp = [t.accent, t.ink, t.inkSoft, t.muted, t.dim, t.borderStrong];

  const dotColors = [];
  langs.forEach((l, i) => {
    const count = Math.round(l.percentage);
    for (let k = 0; k < count && dotColors.length < 100; k++) {
      dotColors.push(ramp[i % ramp.length]);
    }
  });
  while (dotColors.length < 100) dotColors.push(ramp[ramp.length - 1]);

  const mx = 28;
  const my = 66;
  const pitch = 22;
  const dots = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const cx = mx + c * pitch + 8;
    const cy = my + r * pitch + 8;
    const delay = ((c + r) * 0.16).toFixed(2);
    dots.push(
      `<circle class="mosaic-dot anim" style="animation-delay:${delay}s" cx="${cx}" cy="${cy}" r="7.8" fill="${dotColors[i]}" />`
    );
  }

  const rows = langs
    .map((l, i) => {
      const y = 112 + i * 31;
      const rule =
        i > 0
          ? `<line x1="296" y1="${y - 19}" x2="${W - 24}" y2="${y - 19}" stroke="${t.grid}" stroke-width="1" />`
          : "";
      return `
        ${rule}
        <circle cx="305" cy="${y - 5}" r="5" fill="${ramp[i % ramp.length]}" />
        <text class="mono ink" x="322" y="${y}" font-size="14.5" font-weight="${i === 0 ? "700" : "400"}">${esc(l.name)}</text>
        <text class="num muted" x="630" y="${y}" font-size="12.5" text-anchor="end">${String(l.repos).padStart(2, "0")} REPOS</text>
        <text class="num muted" x="760" y="${y}" font-size="12.5" text-anchor="end">${fmtBytes(l.bytes)}</text>
        <text class="num ${i === 0 ? "accent" : "ink"}" x="${W - 24}" y="${y}" font-size="15.5" font-weight="700" text-anchor="end">${l.percentage}%</text>
      `;
    })
    .join("");

  const sourceTag = data.languagesSource === "curated" ? "CURATED MIX" : "CODE SHARE";
  const extraCss = `
    .mosaic-dot { animation: dotBreath 5.2s ease-in-out infinite; }
    @keyframes dotBreath { 0%, 72%, 100% { opacity: 1; } 18% { opacity: 0.62; } }
  `;

  const body = `
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="46" fill="${t.accent}" />
    <text class="mono accent" x="24" y="28" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 04</text>
    <text class="mono ink" x="108" y="28" font-size="12" font-weight="700" letter-spacing="1.5">/ LANGUAGES</text>
    <text class="mono dim" x="${W - 24}" y="28" font-size="11" letter-spacing="1" text-anchor="end">${sourceTag} · 1 DOT = 1%</text>

    ${dots.join("")}
    <line x1="272" y1="62" x2="272" y2="282" stroke="${t.grid}" stroke-width="1" />

    <text class="mono dim" x="296" y="80" font-size="11" letter-spacing="1">LANGUAGE</text>
    <text class="mono dim" x="630" y="80" font-size="11" letter-spacing="1" text-anchor="end">COUNT</text>
    <text class="mono dim" x="760" y="80" font-size="11" letter-spacing="1" text-anchor="end">EST.</text>
    <text class="mono dim" x="${W - 24}" y="80" font-size="11" letter-spacing="1" text-anchor="end">SHARE</text>
    <line x1="296" y1="88" x2="${W - 24}" y2="88" stroke="${t.borderStrong}" stroke-width="1" />
    ${rows}
  `;

  return svgShell(W, H, t, "Language dot mosaic", extraCss, body);
}

function renderCadence(config, data, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 326;
  const weeks = data.calendar.weeks.slice(-52);
  const longest = data.calendar.streaks.longest;
  const current = data.calendar.streaks.current;
  const dow = data.calendar.dayOfWeek;
  const peakDay = data.calendar.peakDay;
  const activeDaysCount = weeks.flatMap((w) => w.days).filter((d) => d.count > 0).length;

  const step = 16;
  const mx = 26;
  const my = 86;
  const maxDaily = Math.max(1, peakDay?.count || 1);

  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const monthLabels = [];
  let prevMonth = -1;
  const dots = [];
  let peakCoords = null;
  let streakMinW = 999;
  let streakMaxW = -1;

  for (let w = 0; w < weeks.length; w++) {
    const firstDate = weeks[w].days[0]?.date;
    if (firstDate) {
      const m = Number(firstDate.slice(5, 7)) - 1;
      if (m !== prevMonth && w < weeks.length - 1) {
        const nextFirst = weeks[Math.min(weeks.length - 1, w + 1)].days[0]?.date;
        const skipFirst = w === 0 && nextFirst && Number(nextFirst.slice(5, 7)) - 1 !== m;
        if (!skipFirst) {
          monthLabels.push(
            `<text class="mono dim" x="${mx + w * step}" y="${my - 14}" font-size="10.5" letter-spacing="0.8">${months[m]}</text>`
          );
        }
        prevMonth = m;
      }
    }
    for (let d = 0; d < weeks[w].days.length; d++) {
      const day = weeks[w].days[d];
      const cx = mx + w * step + 6;
      const cy = my + d * step + 6;
      const inLongest =
        longest.length > 0 && day.date >= longest.start && day.date <= longest.end;
      if (inLongest) {
        streakMinW = Math.min(streakMinW, w);
        streakMaxW = Math.max(streakMaxW, w);
      }

      if (day.count <= 0) {
        dots.push(`<circle cx="${cx}" cy="${cy}" r="1.8" fill="${t.heat0}" />`);
      } else {
        const ratio = day.count / maxDaily;
        const r = (4.5 + ratio * 2.5).toFixed(2);
        const col =
          ratio > 0.75 ? t.heat4 : ratio > 0.5 ? t.heat3 : ratio > 0.25 ? t.heat2 : t.heat1;
        dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" />`);
        if (peakDay?.date && day.date === peakDay.date) {
          peakCoords = { cx, cy };
        }
      }
    }
  }

  let highlightRing = "";
  let bottomCallout = "";
  if (peakCoords) {
    highlightRing = `
      <circle class="reticle-ring anim" cx="${peakCoords.cx}" cy="${peakCoords.cy}" r="11" fill="none" stroke="${t.accent}" stroke-width="1.3" />
    `;
  }
  if (longest.length >= 2 && streakMaxW >= streakMinW) {
    const bx1 = mx + streakMinW * step + 2;
    const bx2 = mx + streakMaxW * step + 10;
    const by = my + 7 * step + 6;
    bottomCallout = `
      <path d="M${bx1} ${by}v6h${bx2 - bx1}v-6" fill="none" stroke="${t.accent}" stroke-width="1" />
      <text class="mono accent" x="${((bx1 + bx2) / 2).toFixed(1)}" y="${by + 19}" font-size="10.5" font-weight="700" text-anchor="middle" letter-spacing="0.8">LONGEST · ${longest.length}D (${fmtShortDate(longest.start)}–${fmtShortDate(longest.end)})</text>
    `;
  } else if (peakCoords && peakDay?.count > 0) {
    bottomCallout = `
      <text class="mono accent" x="${Math.min(720, peakCoords.cx)}" y="${my + 7 * step + 22}" font-size="10.5" font-weight="700" text-anchor="middle" letter-spacing="0.8">PEAK · ${peakDay.count} ON ${fmtShortDate(peakDay.date)}</text>
    `;
  }

  // Bottom horizontal KPI strip + 7-day stem histogram + stretching cat
  const hx0 = 562;
  const hBot = 294;
  const hMaxH = 44;
  const dowLabels = ["S", "M", "T", "W", "T", "F", "S"];
  const dowStems = dow.ratios
    .map((ratio, i) => {
      const bx = hx0 + i * 26;
      const isPeak = dow.labels[i] === dow.peakDay && dow.peakCount > 0;
      const topY = ratio > 0 ? hBot - Math.max(8, Math.round(ratio * hMaxH)) : hBot;
      return `
        ${ratio > 0 ? `<line x1="${bx + 6}" y1="${hBot}" x2="${bx + 6}" y2="${topY}" stroke="${isPeak ? t.accent : t.inkSoft}" stroke-width="${isPeak ? 2.5 : 2}" />` : ""}
        <circle cx="${bx + 6}" cy="${topY}" r="${ratio > 0 ? (isPeak ? 4 : 3) : 1.6}" fill="${isPeak ? t.accent : ratio > 0 ? t.ink : t.dim}" />
        <text class="mono ${isPeak ? "accent" : "dim"}" x="${bx + 6}" y="${hBot + 18}" font-size="10.5" text-anchor="middle">${dowLabels[i]}</text>
      `;
    })
    .join("");

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const stretchA = renderSprite(CAT_STRETCH_A, 782, 274, 3.6, catPalette, "frame-a anim");
  const stretchB = renderSprite(CAT_STRETCH_B, 782, 274, 3.6, catPalette, "frame-b anim");

  const legend = [
    { r: 1.8, c: t.heat0 },
    { r: 3.4, c: t.heat1 },
    { r: 4.5, c: t.heat2 },
    { r: 5.5, c: t.heat3 },
    { r: 6.4, c: t.heat4 },
  ]
    .map((d, i) => `<circle cx="${74 + i * 18}" cy="${my + 7 * step + 18}" r="${d.r}" fill="${d.c}" />`)
    .join("");

  const extraCss = `
    .reticle-ring { transform-box: fill-box; transform-origin: center; animation: ringPulse 2.6s ease-in-out infinite; }
    @keyframes ringPulse { 0%, 100% { transform: scale(1); opacity: 0.9; } 50% { transform: scale(1.22); opacity: 0.35; } }
    .frame-a { animation: strA 3.8s steps(1, end) infinite; }
    .frame-b { animation: strB 3.8s steps(1, end) infinite; }
    @keyframes strA { 0%, 62% { opacity: 1; } 63%, 100% { opacity: 0; } }
    @keyframes strB { 0%, 62% { opacity: 0; } 63%, 100% { opacity: 1; } }
  `;

  const body = `
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="46" fill="${t.accent}" />
    <text class="mono accent" x="24" y="28" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 05</text>
    <text class="mono ink" x="108" y="28" font-size="12" font-weight="700" letter-spacing="1.5">/ APERTURE CADENCE</text>
    <text class="num dim" x="${W - 24}" y="28" font-size="11" letter-spacing="1" text-anchor="end">ACTUAL · ${fmtNum(data.calendar.totalContributions)} IN 52W</text>

    ${monthLabels.join("")}
    ${dots.join("")}
    ${highlightRing}
    ${bottomCallout}

    <text class="mono dim" x="26" y="${my + 7 * step + 22}" font-size="10" letter-spacing="0.8">LOW</text>
    ${legend}
    <text class="mono dim" x="164" y="${my + 7 * step + 22}" font-size="10" letter-spacing="0.8">HIGH</text>

    <line x1="0" y1="234" x2="${W}" y2="234" stroke="${t.grid}" stroke-width="1" />

    <text class="mono dim" x="26" y="262" font-size="10.5" letter-spacing="1">TOTAL</text>
    <text class="num ink" x="26" y="294" font-size="26" font-weight="700">${fmtNum(data.calendar.totalContributions)}</text>

    <line x1="120" y1="250" x2="120" y2="306" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="140" y="262" font-size="10.5" letter-spacing="1">ACTIVE</text>
    <text class="num accent" x="140" y="294" font-size="26" font-weight="700">${activeDaysCount}D</text>

    <line x1="236" y1="250" x2="236" y2="306" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="256" y="262" font-size="10.5" letter-spacing="1">STREAK (CUR/MAX)</text>
    <text class="num ink" x="256" y="294" font-size="24" font-weight="700">${current.length}D / ${longest.length}D</text>

    <line x1="428" y1="250" x2="428" y2="306" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="448" y="262" font-size="10.5" letter-spacing="1">PEAK DOW</text>
    <text class="num ink" x="448" y="294" font-size="24" font-weight="700">${esc(dow.peakDay)}</text>

    <line x1="540" y1="234" x2="540" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    <line x1="${hx0 - 4}" y1="${hBot}" x2="${hx0 + 174}" y2="${hBot}" stroke="${t.grid}" stroke-width="1" />
    ${dowStems}

    ${stretchA}
    ${stretchB}
  `;

  return svgShell(W, H, t, "Actual 52-week contribution cadence", extraCss, body);
}

function renderShippedHeading(config, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 58;
  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const peekA = renderSprite(CAT_PEEK_A, W - 92, 34, 4.2, catPalette, "frame-a anim");
  const peekB = renderSprite(CAT_PEEK_B, W - 92, 34, 4.2, catPalette, "frame-b anim");

  const extraCss = `
    .peek-bob { animation: pkRise 5s ease-in-out infinite; }
    @keyframes pkRise { 0%, 100% { transform: translateY(4px); } 45%, 65% { transform: translateY(0px); } }
    .frame-a { animation: pkA 4.2s steps(1, end) infinite; }
    .frame-b { animation: pkB 4.2s steps(1, end) infinite; }
    @keyframes pkA { 0%, 82% { opacity: 1; } 83%, 91% { opacity: 0; } 92%, 100% { opacity: 1; } }
    @keyframes pkB { 0%, 82% { opacity: 0; } 83%, 91% { opacity: 1; } 92%, 100% { opacity: 0; } }
  `;

  const body = `
    <defs><clipPath id="peek-clip"><rect x="${W - 110}" y="2" width="96" height="55" /></clipPath></defs>
    <rect x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <text class="mono accent" x="24" y="34" font-size="12" font-weight="700" letter-spacing="1.5">PLATE 06</text>
    <text class="mono ink" x="108" y="34" font-size="12" font-weight="700" letter-spacing="1.5">/ SELECTED SYSTEMS</text>
    <text class="mono dim" x="308" y="34" font-size="11" letter-spacing="1">${config.projects.length} EXHIBITS</text>
    <g clip-path="url(#peek-clip)">
      <g class="peek-bob anim">${peekA}${peekB}</g>
    </g>
  `;

  return svgShell(W, H, t, "Selected systems heading", extraCss, body);
}

function renderMotif(motif, t, x, y) {
  if (motif === "vault") {
    return `
      <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1.2">
        <rect x="0" y="0" width="76" height="44" />
        <rect x="10" y="8" width="56" height="28" />
        <rect x="22" y="16" width="32" height="12" stroke="${t.accent}" />
        <circle cx="38" cy="22" r="2.5" fill="${t.accent}" stroke="none" />
      </g>`;
  }
  if (motif === "tensor") {
    const dots = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        const diag = r === c % 3;
        dots.push(
          `<circle cx="${10 + c * 14}" cy="${8 + r * 14}" r="${diag ? 3 : 2}" fill="${diag ? t.accent : t.muted}" />`
        );
      }
    }
    return `
      <g transform="translate(${x} ${y})">
        <line x1="10" y1="8" x2="66" y2="36" stroke="${t.accent}" stroke-width="1.2" opacity="0.65" />
        ${dots.join("")}
      </g>`;
  }
  if (motif === "planes") {
    return `
      <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1.2">
        <rect x="0" y="2" width="76" height="40" />
        <rect x="19" y="12" width="38" height="20" stroke="${t.accent}" />
        <line x1="0" y1="2" x2="19" y2="12" />
        <line x1="76" y1="2" x2="57" y2="12" />
        <line x1="0" y1="42" x2="19" y2="32" />
        <line x1="76" y1="42" x2="57" y2="32" />
      </g>`;
  }
  return `
    <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1.2">
      <ellipse cx="38" cy="22" rx="36" ry="18" />
      <ellipse cx="38" cy="22" rx="24" ry="12" />
      <ellipse cx="38" cy="22" rx="12" ry="6" stroke="${t.accent}" />
      <circle cx="38" cy="22" r="2.5" fill="${t.accent}" stroke="none" />
    </g>`;
}

function renderProject(config, data, project, index, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 190;
  const idxStr = String(index + 1).padStart(2, "0");
  const stats = data.projects?.[project.id] || { stars: null };
  const langUpper = project.language.toUpperCase();
  const langLabelW = Math.round(langUpper.length * 8.2);
  const langSqX = W - 26 - langLabelW - 18;
  const starX = langSqX - 20;
  const starText =
    typeof stats.stars === "number"
      ? `<text class="num muted" x="${starX}" y="30" font-size="12" text-anchor="end">★ ${stats.stars}</text>`
      : "";

  const descLines = wrapText(project.description, 74, 2);
  const descSvg = descLines
    .map(
      (line, i) =>
        `<text class="mono ink-soft" x="26" y="${106 + i * 21}" font-size="14">${esc(line)}</text>`
    )
    .join("");

  let tagX = 26;
  const tagY = 144;
  const tagSvgs = project.tags
    .slice(0, 3)
    .map((tag) => {
      const label = tag.toUpperCase();
      const tw = Math.round(label.length * 7.6 + 22);
      const out = `
        <rect x="${tagX}" y="${tagY}" width="${tw}" height="28" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
        <text class="mono muted" x="${tagX + tw / 2}" y="${tagY + 18}" font-size="11.5" text-anchor="middle" letter-spacing="0.6">${esc(label)}</text>
      `;
      tagX += tw + 10;
      return out;
    })
    .join("");

  const extraCss = `
    .spine-pulse { animation: spineFade 5.6s ease-in-out infinite; }
    @keyframes spineFade { 0%, 70%, 100% { opacity: 1; } 35% { opacity: 0.45; } }
  `;

  const body = `
    <rect class="spine-pulse anim" style="animation-delay:${(index * 0.9).toFixed(1)}s" x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <polygon points="${W - 18},0 ${W},0 ${W},18" fill="${t.grid}" opacity="0.55" />

    <text class="num accent" x="26" y="30" font-size="12" font-weight="700" letter-spacing="1.4">EXHIBIT ${idxStr}</text>
    ${starText}
    <circle cx="${langSqX + 4}" cy="26" r="4.5" fill="${project.language === "C++" ? t.accent : t.ink}" />
    <text class="mono ink-soft" x="${W - 26}" y="30" font-size="12" text-anchor="end" letter-spacing="0.8">${esc(langUpper)}</text>

    <line x1="26" y1="44" x2="${W - 26}" y2="44" stroke="${t.grid}" stroke-width="1" />
    <text class="mono ink" x="26" y="79" font-size="26" font-weight="700" letter-spacing="0.4">${esc(project.name)}</text>
    ${descSvg}

    ${tagSvgs}
    ${renderMotif(project.motif, t, W - 102, 130)}
  `;

  return svgShell(W, H, t, `${project.name} exhibit card`, extraCss, body);
}

function renderLink(config, link, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 74;
  const icon = getIcon(link.slug);

  const extraCss = `
    .arrow-nudge { animation: nudge 3.2s ease-in-out infinite; }
    @keyframes nudge { 0%, 70%, 100% { transform: translate(0px, 0px); } 82% { transform: translate(4px, -2px); } }
  `;

  const body = `
    <rect x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <rect x="20" y="17" width="40" height="40" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
    <g transform="translate(29 26) scale(${(22 / 24).toFixed(4)})">
      <path d="${icon.path}" fill="${t.accent}" />
    </g>
    <text class="mono ink" x="78" y="35" font-size="15" font-weight="700" letter-spacing="1.6">${esc(link.label)}</text>
    <text class="mono muted" x="78" y="54" font-size="12.5" letter-spacing="0.4">${esc(link.sublabel)}</text>
    <text class="mono accent arrow-nudge anim" x="${W - 26}" y="44" font-size="22" font-weight="700" text-anchor="end">↗</text>
  `;

  return svgShell(W, H, t, `${link.label} link card`, extraCss, body);
}

function renderFooter(config, mode) {
  const t = config.themes[mode];
  const W = CARD_W;
  const H = 160;
  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const topSprockets = sprocketStripHorizontal(6, 16, W - 30, 34, t.bg, t.grid);
  const botSprockets = sprocketStripHorizontal(H - 14, 16, W - 30, 34, t.bg, t.grid);

  const catA = renderSprite(CAT_ROOMBA_A, 11, 0, 3.3, catPalette, "frame-a anim");
  const catB = renderSprite(CAT_ROOMBA_B, 11, 0, 3.3, catPalette, "frame-b anim");
  const chassisFill = mode === "dark" ? "#1E1E26" : "#1D1C21";
  const chassisTrim = mode === "dark" ? t.inkSoft : "#4E4A45";

  const lintSpecks = [150, 290, 440, 590, 730]
    .map((lx, i) => `<rect x="${lx}" y="76" width="4" height="3" fill="${i % 2 === 0 ? t.muted : t.dim}" />`)
    .join("");

  const stages = config.footer.stages;
  const stageW = 72;
  const stageGap = 16;
  const stStartX = 290;
  const cmdY = 116;
  const stageSvgs = stages
    .map((label, i) => {
      const sx = stStartX + i * (stageW + stageGap);
      const isInit = i === 0;
      const arrow =
        i < stages.length - 1
          ? `<text class="mono dim" x="${sx + stageW + 8}" y="${cmdY}" font-size="10.5" text-anchor="middle">→</text>`
          : "";
      return `
        <rect class="st-box st-${i} anim" x="${sx}" y="${cmdY - 17}" width="${stageW}" height="26" fill="${isInit ? t.accent : t.surface}" stroke="${isInit ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono st-lbl st-l-${i} anim" x="${sx + stageW / 2}" y="${cmdY}" font-size="9.5" font-weight="700" fill="${isInit ? t.accentInk : t.muted}" text-anchor="middle" letter-spacing="0.9">${esc(label.toUpperCase())}</text>
        ${arrow}
      `;
    })
    .join("");

  const extraCss = `
    .roomba-ride {
      transform: translateX(396px);
      animation: roombaPatrol 10s linear -4.6s infinite;
    }
    @keyframes roombaPatrol {
      0%, 100% { transform: translateX(40px); }
      46% { transform: translateX(756px); }
      50% { transform: translateX(752px); }
      96% { transform: translateX(40px); }
    }
    .roomba-flip {
      transform-origin: 41px 26px;
      transform: scaleX(1);
      animation: roombaTurn 10s steps(1, end) -4.6s infinite;
    }
    @keyframes roombaTurn {
      0%, 47% { transform: scaleX(1); }
      48%, 97% { transform: scaleX(-1); }
      98%, 100% { transform: scaleX(1); }
    }
    .lidar-dot { animation: lidarBlink 1.1s steps(1, end) infinite; }
    @keyframes lidarBlink { 0%, 55% { opacity: 1; } 56%, 100% { opacity: 0.25; } }
    .sweeper { animation: sweepSpin 0.4s steps(1, end) infinite; }
    @keyframes sweepSpin { 0%, 49% { transform: scaleX(1); } 50%, 100% { transform: scaleX(0.4); } }
    .roomba-bonk-r { opacity: 0; animation: bonkR 10s steps(1, end) -4.6s infinite; }
    .roomba-bonk-l { opacity: 0; animation: bonkL 10s steps(1, end) -4.6s infinite; }
    @keyframes bonkR { 45%, 48% { opacity: 1; } 0%, 44%, 49%, 100% { opacity: 0; } }
    @keyframes bonkL { 95%, 98% { opacity: 1; } 0%, 94%, 99%, 100% { opacity: 0; } }

    .frame-a { animation: rbBlinkA 4.8s steps(1, end) infinite; }
    .frame-b { animation: rbBlinkB 4.8s steps(1, end) infinite; }
    @keyframes rbBlinkA { 0%, 84% { opacity: 1; } 85%, 93% { opacity: 0; } 94%, 100% { opacity: 1; } }
    @keyframes rbBlinkB { 0%, 84% { opacity: 0; } 85%, 93% { opacity: 1; } 94%, 100% { opacity: 0; } }

    .st-0 { animation: stBox0 5.2s steps(1, end) infinite; }
    .st-1 { animation: stBox1 5.2s steps(1, end) infinite; }
    .st-2 { animation: stBox2 5.2s steps(1, end) infinite; }
    .st-3 { animation: stBox3 5.2s steps(1, end) infinite; }
    .st-l-0 { animation: stLbl0 5.2s steps(1, end) infinite; }
    .st-l-1 { animation: stLbl1 5.2s steps(1, end) infinite; }
    .st-l-2 { animation: stLbl2 5.2s steps(1, end) infinite; }
    .st-l-3 { animation: stLbl3 5.2s steps(1, end) infinite; }
    @keyframes stBox0 { 0%, 24% { fill: ${t.accent}; stroke: ${t.accent}; } 25%, 100% { fill: ${t.surface}; stroke: ${t.grid}; } }
    @keyframes stBox1 { 25%, 49% { fill: ${t.accent}; stroke: ${t.accent}; } 0%, 24%, 50%, 100% { fill: ${t.surface}; stroke: ${t.grid}; } }
    @keyframes stBox2 { 50%, 74% { fill: ${t.accent}; stroke: ${t.accent}; } 0%, 49%, 75%, 100% { fill: ${t.surface}; stroke: ${t.grid}; } }
    @keyframes stBox3 { 75%, 99% { fill: ${t.accent}; stroke: ${t.accent}; } 0%, 74%, 100% { fill: ${t.surface}; stroke: ${t.grid}; } }
    @keyframes stLbl0 { 0%, 24% { fill: ${t.accentInk}; } 25%, 100% { fill: ${t.muted}; } }
    @keyframes stLbl1 { 25%, 49% { fill: ${t.accentInk}; } 0%, 24%, 50%, 100% { fill: ${t.muted}; } }
    @keyframes stLbl2 { 50%, 74% { fill: ${t.accentInk}; } 0%, 49%, 75%, 100% { fill: ${t.muted}; } }
    @keyframes stLbl3 { 75%, 99% { fill: ${t.accentInk}; } 0%, 74%, 100% { fill: ${t.muted}; } }
    .status-dot { animation: dotBeat 2s ease-in-out infinite; }
    @keyframes dotBeat { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
  `;

  const body = `
    <defs><clipPath id="footer-stage-clip"><rect x="1" y="19" width="${W - 2}" height="64" /></clipPath></defs>

    <rect x="1" y="1" width="${W - 2}" height="18" fill="${t.surface}" />
    ${topSprockets}
    <line x1="0" y1="19" x2="${W}" y2="19" stroke="${t.grid}" stroke-width="1" />

    <g clip-path="url(#footer-stage-clip)">
      <text class="mono dim" x="24" y="39" font-size="10.5" letter-spacing="1">ROOMBA_OS v2.4</text>
      <text class="mono dim" x="${W - 24}" y="39" font-size="10.5" letter-spacing="1" text-anchor="end">UNBOTHERED</text>

      <line x1="20" y1="79" x2="${W - 20}" y2="79" stroke="${t.grid}" stroke-width="1" stroke-dasharray="3 6" />
      <line x1="30" y1="50" x2="30" y2="79" stroke="${t.borderStrong}" stroke-width="2" />
      <line x1="${W - 30}" y1="50" x2="${W - 30}" y2="79" stroke="${t.borderStrong}" stroke-width="2" />

      ${lintSpecks}

      <text class="mono accent roomba-bonk-r anim" x="${W - 40}" y="52" font-size="11" font-weight="700" text-anchor="end">*bonk*</text>
      <text class="mono accent roomba-bonk-l anim" x="40" y="52" font-size="11" font-weight="700">*bonk*</text>

      <g class="roomba-ride anim">
        <g transform="translate(0 30)">
          <g class="roomba-flip anim">
            ${catA}
            ${catB}
            <rect x="2" y="33" width="78" height="12" rx="2" fill="${chassisFill}" stroke="${t.borderStrong}" stroke-width="1" />
            <rect x="3" y="33" width="76" height="2" fill="${chassisTrim}" />
            <rect x="56" y="28" width="13" height="5" fill="${chassisFill}" stroke="${t.borderStrong}" stroke-width="1" />
            <rect class="lidar-dot anim" x="59" y="26" width="7" height="3" fill="${t.accent}" />
            <rect x="78" y="35" width="3" height="8" fill="${t.accent}" />
            <rect x="13" y="45" width="13" height="4" fill="${t.accent}" opacity="0.88" />
            <rect x="52" y="45" width="13" height="4" fill="${t.accent}" opacity="0.88" />
            <g transform="translate(74 46)"><rect class="sweeper anim" x="0" y="0" width="9" height="2" fill="${t.muted}" /></g>
          </g>
        </g>
      </g>
    </g>

    <line x1="0" y1="84" x2="${W}" y2="84" stroke="${t.grid}" stroke-width="1" />
    <text class="mono accent" x="24" y="${cmdY}" font-size="14" font-weight="700">$</text>
    <text class="mono ink" x="42" y="${cmdY}" font-size="14">${esc(config.footer.command)}</text>

    ${stageSvgs}

    <rect class="status-dot anim" x="688" y="${cmdY - 8}" width="7" height="7" fill="${t.accent}" />
    <text class="mono accent" x="${W - 24}" y="${cmdY}" font-size="11.5" font-weight="700" text-anchor="end" letter-spacing="1">${esc(config.footer.status)}</text>

    <line x1="0" y1="${H - 19}" x2="${W}" y2="${H - 19}" stroke="${t.grid}" stroke-width="1" />
    <rect x="1" y="${H - 18}" width="${W - 2}" height="17" fill="${t.surface}" />
    ${botSprockets}
  `;

  return svgShell(W, H, t, "Darkroom Roomba cat footer", extraCss, body);
}

function pictureBlock(name, alt, href = "") {
  const inner = [
    `<picture>`,
    `  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />`,
    `  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />`,
    `  <img alt="${esc(alt)}" src="profile/cards/${name}-dark.svg" width="100%" />`,
    `</picture>`,
  ].join("\n");
  const wrapped = href ? `<a href="${href}">\n${inner}\n</a>` : inner;
  return `<p align="center">\n${wrapped}\n</p>`;
}

function buildReadme(config) {
  const blocks = [
    pictureBlock("hero", `${config.owner.fullName} — ${config.owner.role}`),
    pictureBlock("changelog", "Exposure log"),
    pictureBlock("arsenal", "Arsenal 4x4 keycap matrix"),
    pictureBlock("telemetry", "Live public GitHub telemetry"),
    pictureBlock("languages", "Language dot mosaic"),
    pictureBlock("cadence", "Actual 52-week contribution cadence"),
    pictureBlock("shipped-heading", "Selected systems"),
    ...config.projects.map((p) => pictureBlock(`project-${p.id}`, p.name, p.url)),
    ...config.links.map((l) => pictureBlock(`link-${l.id}`, l.label, l.url)),
    pictureBlock("footer", "Darkroom Roomba cat footer"),
  ];
  return `<!-- Auto-generated by profile/render.mjs — mobile-first full-width 880px Darkroom cards. -->\n\n${blocks.join("\n\n")}\n`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  const data = JSON.parse(await fs.readFile(DATA_PATH, "utf8"));
  await fs.mkdir(CARDS_DIR, { recursive: true });

  console.log("[render] Computing circular halftone portrait...");
  const portrait = await buildHalftonePortrait(config);

  const outputs = [];
  for (const mode of ["dark", "light"]) {
    outputs.push([`hero-${mode}.svg`, renderHero(config, data, mode, portrait)]);
    outputs.push([`changelog-${mode}.svg`, renderChangelog(config, mode)]);
    outputs.push([`arsenal-${mode}.svg`, renderArsenal(config, mode)]);
    outputs.push([`telemetry-${mode}.svg`, renderTelemetry(config, data, mode)]);
    outputs.push([`languages-${mode}.svg`, renderLanguages(config, data, mode)]);
    outputs.push([`cadence-${mode}.svg`, renderCadence(config, data, mode)]);
    outputs.push([`shipped-heading-${mode}.svg`, renderShippedHeading(config, mode)]);
    config.projects.forEach((proj, idx) => {
      outputs.push([`project-${proj.id}-${mode}.svg`, renderProject(config, data, proj, idx, mode)]);
    });
    config.links.forEach((link) => {
      outputs.push([`link-${link.id}-${mode}.svg`, renderLink(config, link, mode)]);
    });
    outputs.push([`footer-${mode}.svg`, renderFooter(config, mode)]);
  }

  for (const [filename, svg] of outputs) {
    await fs.writeFile(path.join(CARDS_DIR, filename), svg, "utf8");
  }
  await fs.writeFile(README_PATH, buildReadme(config), "utf8");

  console.log(`[render] Generated ${outputs.length} mobile-first 880px SVGs and updated README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
