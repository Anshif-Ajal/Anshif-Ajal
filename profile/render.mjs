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

/** Merge pixel sprite lines into crisp vector paths keyed by character. */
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

/** Sharp darkroom monochrome pixel cat sprites (crimson slit eyes!) */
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

/**
 * Architectural heavy condensed sliced-stencil display wordmark glyphs (100x100 view space per letter,
 * razor 5px horizontal architectural cut cleanly across the midline y=47..52).
 */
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
  // Clean horizontal stencil slice cutting razor across all letters + subtle crimson tick at baseline
  return `
    <g transform="translate(${x} ${y}) scale(${scale})">
      ${groups.join("")}
      <rect x="-4" y="48.5" width="${totalW + 8}" height="5" fill="${bgCut}" />
      <rect class="blink-block anim" x="${totalW + 18}" y="76" width="24" height="24" fill="${accentFill}" />
    </g>
  `;
}

/**
 * Generates variable-radius circular halftone portrait paths for dark and light modes.
 * Positive polarity in BOTH modes:
 * - dark mode: brighter highlights -> bigger silver-gelatin alabaster circles on void #08080A
 * - light mode: darker shadows -> bigger carbon ink circles on warm cotton-rag #F4F0E8
 */
async function buildHalftonePortrait(config) {
  const avatarFile = path.join(ROOT, config.owner.avatarPath);
  const grid = config.avatar?.grid ?? 54;
  const cropScale = config.avatar?.cropScale ?? 0.96;
  const offsetY = config.avatar?.offsetY ?? 0.0;
  const contrast = config.avatar?.contrast ?? 1.24;
  const gamma = config.avatar?.gamma ?? 0.96;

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

  // Sample outer backdrop luminance & clean flood-fill separation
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

  // Keep only the single largest foreground connected component (removes stray corner wedges)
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
        // Subtle optical contact-sheet micro-dot grid in backdrop
        if ((x + y) % 2 === 0 && x % 2 === 0 && y % 2 === 0) {
          bgGuide.push(`<circle cx="${cx}" cy="${cy}" r="0.6" />`);
        }
        continue;
      }

      // Positive polarity in BOTH modes:
      // dark: bright fur/eyes = large alabaster circles; dark shadows = tiny/empty
      // light: dark fur/pupils/nose = large carbon-ink circles; bright highlights = tiny/empty
      const weight = mode === "dark" ? lum : 1 - lum;
      const r = Math.sqrt(weight) * maxR;
      if (r < 0.48) continue;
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
    holes.push(`<rect x="${x}" y="${y}" width="10" height="16" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1" />`);
  }
  return holes.join("");
}

function sprocketStripHorizontal(y, xStart, xEnd, step, fill, stroke) {
  const holes = [];
  for (let x = xStart; x <= xEnd; x += step) {
    holes.push(`<rect x="${x}" y="${y}" width="16" height="8" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="1" />`);
  }
  return holes.join("");
}

function chamferPolygon(x, y, w, h, cut = 8) {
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
      .sprint-wrap { transform: translateX(620px) !important; }
      .sprint-trail { display: none !important; }
      .roomba-ride { transform: translateX(596px) !important; }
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
  const W = 1280;
  const H = 450;
  const frameSize = 338;
  const fx = 52;
  const fy = 70;

  const halftoneSvg = renderHalftoneCircles(portrait, fx, fy, frameSize, mode, t);
  const sprockets = sprocketStripVertical(14, 52, 408, 32, t.bg, t.grid);
  const wordmark = renderStencilWordmark(
    config.owner.headerName.toUpperCase(),
    468,
    112,
    1.14,
    t.ink,
    t.bg,
    t.accent
  );

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const catA = renderSprite(CAT_SIT_A, 1148, 330, 4, catPalette, "frame-a anim");
  const catB = renderSprite(CAT_SIT_B, 1148, 330, 4, catPalette, "frame-b anim");

  const extraCss = `
    .st-glyph {
      animation: glyphBreath 6.5s ease-in-out infinite;
    }
    @keyframes glyphBreath {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.86; }
    }
    .blink-block {
      animation: blkBlink 1.1s steps(1, end) infinite;
    }
    @keyframes blkBlink {
      0%, 54% { opacity: 1; }
      55%, 100% { opacity: 0; }
    }
    .shutter-sweep {
      animation: shutterPass 5.6s cubic-bezier(0.45, 0, 0.55, 1) infinite;
    }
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

    <!-- 35mm left film edge rail -->
    <rect x="1" y="1" width="36" height="${H - 2}" fill="${t.surface}" />
    <line x1="37" y1="0" x2="37" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    ${sprockets}

    <!-- Top micro film rail -->
    <line x1="37" y1="38" x2="${W}" y2="38" stroke="${t.grid}" stroke-width="1" />
    <rect x="52" y="15" width="8" height="8" fill="${t.accent}" />
    <text class="mono ink" x="68" y="23" font-size="10.5" font-weight="700" letter-spacing="1.6">DARKROOM // 36A</text>
    <text class="mono dim" x="218" y="23" font-size="10" letter-spacing="1.2">F/1.4 · 1/125 · ISO 400</text>
    <text class="mono muted" x="1252" y="23" font-size="10.5" letter-spacing="1.5" text-anchor="end">${esc(config.owner.username.toUpperCase())} · CONTACT SHEET</text>

    <!-- Signature vertical crimson plumb-line divider -->
    <line x1="424" y1="38" x2="424" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    <line x1="424" y1="38" x2="424" y2="122" stroke="${t.accent}" stroke-width="2" />
    <rect x="421" y="120" width="6" height="6" fill="${t.accent}" />

    <!-- Halftone portrait frame (rangefinder optical corner marks) -->
    <rect x="${fx}" y="${fy}" width="${frameSize}" height="${frameSize}" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
    <path d="M${fx} ${fy + 18}V${fy}H${fx + 18}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx + frameSize - 18} ${fy}H${fx + frameSize}V${fy + 18}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx} ${fy + frameSize - 18}V${fy + frameSize}H${fx + 18}" fill="none" stroke="${t.accent}" stroke-width="1.5" />
    <path d="M${fx + frameSize - 18} ${fy + frameSize}H${fx + frameSize}V${fy + frameSize - 18}" fill="none" stroke="${t.accent}" stroke-width="1.5" />

    <g clip-path="url(#halftone-clip)">
      ${halftoneSvg}
      <line class="shutter-sweep anim" x1="${fx}" y1="${fy}" x2="${fx}" y2="${fy + frameSize}" stroke="${t.accent}" stroke-width="2" />
    </g>

    <text class="mono dim" x="${fx}" y="429" font-size="9.5" letter-spacing="1.2">HALFTONE ${portrait.grid}x${portrait.grid} · SILVER</text>
    <text class="mono dim" x="${fx + frameSize}" y="429" font-size="9.5" letter-spacing="1.2" text-anchor="end">POS / ${mode.toUpperCase()}</text>

    <!-- Right display specimen bay -->
    <text class="mono accent" x="468" y="82" font-size="11" font-weight="700" letter-spacing="1.8">PLATE 00</text>
    <text class="mono dim" x="546" y="82" font-size="11" letter-spacing="1.6">/ IDENTITY</text>
    <line x1="654" y1="78" x2="1252" y2="78" stroke="${t.grid}" stroke-width="1" />

    ${wordmark}

    <!-- Subtle crimson underline beneath wordmark -->
    <line x1="468" y1="250" x2="620" y2="250" stroke="${t.accent}" stroke-width="2" />
    <line x1="620" y1="250" x2="1252" y2="250" stroke="${t.grid}" stroke-width="1" />

    <!-- Owner bio lines -->
    <text class="mono ink" x="468" y="290" font-size="19" font-weight="700" letter-spacing="0.8">${esc(config.owner.fullName)}</text>
    <text class="mono accent" x="656" y="290" font-size="15" letter-spacing="0.6">@${esc(config.owner.username)}</text>
    <text class="mono ink-soft" x="468" y="324" font-size="15" letter-spacing="0.3">${esc(config.owner.role)}</text>
    <text class="mono muted" x="468" y="354" font-size="12" letter-spacing="1.4">${esc(config.owner.location.toUpperCase())}</text>

    <!-- Darkroom sitting cat with crimson slit eyes -->
    ${catA}
    ${catB}

    <!-- Bottom actual telemetry rail -->
    <line x1="424" y1="386" x2="${W}" y2="386" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="468" y="422" font-size="10.5" letter-spacing="1.2">EST.</text>
    <text class="num ink" x="506" y="422" font-size="11.5" font-weight="700">${esc(config.owner.since)}</text>
    <line x1="564" y1="404" x2="564" y2="432" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="588" y="422" font-size="10.5" letter-spacing="1.2">TZ</text>
    <text class="num ink" x="614" y="422" font-size="11.5" font-weight="700">${esc(config.owner.timezone)}</text>
    <line x1="712" y1="404" x2="712" y2="432" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="736" y="422" font-size="10.5" letter-spacing="1.2">REPOS</text>
    <text class="num ink" x="790" y="422" font-size="11.5" font-weight="700">${String(data.stats.repos).padStart(2, "0")}</text>
    <line x1="830" y1="404" x2="830" y2="432" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="854" y="422" font-size="10.5" letter-spacing="1.2">CONTRIB (52W)</text>
    <text class="num accent" x="972" y="422" font-size="11.5" font-weight="700">${fmtNum(data.calendar.totalContributions)}</text>
    <text class="mono dim" x="1252" y="422" font-size="10.5" letter-spacing="1.3" text-anchor="end">REV 02</text>
  `;

  return svgShell(W, H, t, `${config.owner.fullName} — Darkroom contact sheet hero`, extraCss, body);
}

function renderChangelog(config, mode) {
  const t = config.themes[mode];
  const W = 1280;
  const H = 268;
  const headerH = 46;
  const rowH = (H - headerH) / config.changelog.length;

  const extraCss = `
    .iris-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: irisSpin 14s linear infinite;
    }
    @keyframes irisSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    .active-flash {
      animation: rowFlash 8s steps(1, end) infinite;
    }
    @keyframes rowFlash {
      0%, 24.9% { transform: translateY(0px); }
      25%, 49.9% { transform: translateY(${rowH.toFixed(2)}px); }
      50%, 74.9% { transform: translateY(${(rowH * 2).toFixed(2)}px); }
      75%, 100% { transform: translateY(${(rowH * 3).toFixed(2)}px); }
    }
  `;

  const rows = config.changelog
    .map((item, i) => {
      const yTop = headerH + i * rowH;
      const yMid = yTop + rowH / 2 + 5;
      const rule =
        i > 0
          ? `<line x1="132" y1="${yTop.toFixed(1)}" x2="${W - 28}" y2="${yTop.toFixed(1)}" stroke="${t.grid}" stroke-width="1" />`
          : "";
      const tagIsFeat = item.tag === "feat";
      const plateNum = String(i + 1).padStart(2, "0");

      return `
        ${rule}
        <text class="num dim" x="34" y="${yMid}" font-size="11" letter-spacing="1.2">P.${plateNum}</text>
        <rect x="86" y="${(yMid - 10).toFixed(1)}" width="12" height="12" transform="rotate(45 92 ${(yMid - 4).toFixed(1)})" fill="${tagIsFeat ? t.accent : t.surface}" stroke="${tagIsFeat ? t.accent : t.borderStrong}" stroke-width="1.2" />
        <text class="num muted" x="150" y="${yMid}" font-size="12" font-weight="700" letter-spacing="1">${esc(item.date)}</text>
        <text class="mono ink" x="218" y="${yMid}" font-size="14.5">${esc(item.message)}</text>
        <rect x="1174" y="${(yMid - 14).toFixed(1)}" width="76" height="20" fill="${tagIsFeat ? t.accentSoft : t.tile}" stroke="${tagIsFeat ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono" x="1212" y="${yMid}" font-size="10" font-weight="700" fill="${tagIsFeat ? t.accent : t.muted}" text-anchor="middle" letter-spacing="1.2">${esc(item.tag.toUpperCase())}</text>
      `;
    })
    .join("");

  const body = `
    <line x1="0" y1="${headerH}" x2="${W}" y2="${headerH}" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="${headerH}" fill="${t.accent}" />
    <text class="mono accent" x="28" y="28" font-size="11" font-weight="700" letter-spacing="1.6">PLATE 01</text>
    <text class="mono ink" x="108" y="28" font-size="11" font-weight="700" letter-spacing="1.6">/ EXPOSURE LOG</text>
    <text class="mono dim" x="244" y="28" font-size="10.5" letter-spacing="1.1">CONTACT STRIP · 04 FRAMES</text>

    <!-- Rotating aperture dial icon top-right -->
    <g transform="translate(1240 23)">
      <circle cx="0" cy="0" r="11" fill="none" stroke="${t.borderStrong}" stroke-width="1" />
      <g class="iris-ring anim">
        <line x1="0" y1="-11" x2="0" y2="-6" stroke="${t.accent}" stroke-width="1.5" />
        <line x1="11" y1="0" x2="6" y2="0" stroke="${t.muted}" stroke-width="1" />
        <line x1="0" y1="11" x2="0" y2="6" stroke="${t.muted}" stroke-width="1" />
        <line x1="-11" y1="0" x2="-6" y2="0" stroke="${t.muted}" stroke-width="1" />
        <circle cx="0" cy="0" r="3" fill="none" stroke="${t.accent}" stroke-width="1" />
      </g>
    </g>

    <!-- Continuous vertical crimson plumb-line spine -->
    <line x1="92" y1="${headerH}" x2="92" y2="${H}" stroke="${t.grid}" stroke-width="1" />
    <rect class="active-flash anim" x="90" y="${headerH + 1}" width="4" height="${(rowH - 2).toFixed(1)}" fill="${t.accent}" opacity="0.9" />

    ${rows}
  `;

  return svgShell(W, H, t, "Exposure log timeline", extraCss, body);
}

function renderArsenal(config, mode) {
  const t = config.themes[mode];
  const W = 1280;
  const H = 336;
  const cols = 8;
  const gap = 12;
  const padX = 28;
  const startY = 68;
  const gridW = W - padX * 2;
  const gridH = H - startY - 26;
  const tileW = (gridW - gap * (cols - 1)) / cols;
  const tileH = (gridH - gap) / 2;

  const extraCss = `
    .laser-scan {
      transform: translateX(-80px);
      animation: laserSweep 7.2s linear infinite;
    }
    @keyframes laserSweep {
      0% { transform: translateX(-80px); opacity: 0; }
      6% { opacity: 1; }
      92% { opacity: 1; }
      100% { transform: translateX(${W + 60}px); opacity: 0; }
    }
    .key-icon {
      animation: keyFlash 7.2s ease-in-out infinite;
    }
    @keyframes keyFlash {
      0%, 72%, 100% { fill: ${t.inkSoft}; }
      10% { fill: ${t.accent}; }
      24% { fill: ${t.ink}; }
    }
  `;

  const rowNames = ["A", "B"];
  const tiles = config.stack.slice(0, 16).map((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const icon = getIcon(tool.slug);
    const delay = (0.35 + c * 0.72).toFixed(2);
    const iconSize = 28;
    const iconX = x + (tileW - iconSize) / 2;
    const iconY = y + 36;
    const coord = `${rowNames[r]}${c + 1}`;
    const poly = chamferPolygon(x, y, tileW, tileH, 9);

    return `
      <g>
        <polygon points="${poly}" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
        <line x1="${(x + 1).toFixed(1)}" y1="${(y + tileH - 1.5).toFixed(1)}" x2="${(x + tileW - 1).toFixed(1)}" y2="${(y + tileH - 1.5).toFixed(1)}" stroke="${t.borderStrong}" stroke-width="1.5" />
        <circle cx="${(x + 9).toFixed(1)}" cy="${(y + tileH - 9).toFixed(1)}" r="1.2" fill="${t.dim}" />
        <text class="mono dim" x="${(x + 10).toFixed(1)}" y="${(y + 18).toFixed(1)}" font-size="9.5" letter-spacing="0.8">${coord}</text>
        <g transform="translate(${iconX.toFixed(1)} ${iconY.toFixed(1)}) scale(${(iconSize / 24).toFixed(4)})">
          <path class="key-icon anim" style="animation-delay:${delay}s" d="${icon.path}" fill="${t.inkSoft}" />
        </g>
        <text class="mono ink-soft" x="${(x + tileW / 2).toFixed(1)}" y="${(y + tileH - 18).toFixed(1)}" font-size="10.5" font-weight="700" text-anchor="middle" letter-spacing="0.8">${esc(tool.name.toUpperCase())}</text>
      </g>
    `;
  });

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const crouchCat = renderSprite(CAT_CROUCH, 1200, 18, 2.5, catPalette);

  const body = `
    <defs>
      <clipPath id="arsenal-clip">
        <rect x="${padX}" y="${startY - 6}" width="${gridW}" height="${gridH + 12}" />
      </clipPath>
    </defs>

    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="46" fill="${t.accent}" />
    <text class="mono accent" x="28" y="28" font-size="11" font-weight="700" letter-spacing="1.6">PLATE 02</text>
    <text class="mono ink" x="108" y="28" font-size="11" font-weight="700" letter-spacing="1.6">/ ARSENAL MATRIX</text>
    <text class="mono dim" x="260" y="28" font-size="10.5" letter-spacing="1.1">${config.stack.length} CHAMFERED KEYS · OPTICAL SCAN</text>
    ${crouchCat}

    ${tiles.join("")}

    <!-- Sweeping vertical laser-crimson optical scanner beam -->
    <g clip-path="url(#arsenal-clip)">
      <g class="laser-scan anim">
        <rect x="-24" y="${startY - 6}" width="24" height="${gridH + 12}" fill="${t.accent}" opacity="0.06" />
        <rect x="-6" y="${startY - 6}" width="6" height="${gridH + 12}" fill="${t.accent}" opacity="0.16" />
        <line x1="0" y1="${startY - 6}" x2="0" y2="${startY + gridH + 6}" stroke="${t.accent}" stroke-width="2" />
      </g>
    </g>
  `;

  return svgShell(W, H, t, "Chamfered tech stack matrix", extraCss, body);
}

function renderTelemetry(config, data, mode) {
  const t = config.themes[mode];
  const W = 630;
  const H = 320;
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
  const ky0 = 56;
  const kw = 186;
  const kh = 60;
  const kgap = 12;

  const kpiCells = kpis
    .map((k, i) => {
      const c = i % 3;
      const r = Math.floor(i / 3);
      const x = kx0 + c * (kw + kgap);
      const y = ky0 + r * (kh + kgap);
      return `
        <rect x="${x}" y="${y}" width="${kw}" height="${kh}" fill="${t.surface}" stroke="${k.accent ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono dim" x="${x + 12}" y="${y + 20}" font-size="9.5" letter-spacing="1.1">${k.label}</text>
        <text class="num ${k.accent ? "accent" : "ink"}" x="${x + 12}" y="${y + 49}" font-size="25" font-weight="700">${fmtNum(k.value)}</text>
      `;
    })
    .join("");

  // 52-week REAL contribution impulse stem-plot
  const vel = data.calendar.weeklyVelocity || [];
  const peakVel = Math.max(1, ...vel);
  const peakWeekIdx = vel.indexOf(peakVel);
  const peakWeekStart =
    peakWeekIdx >= 0 ? data.calendar.weeks?.[peakWeekIdx]?.days?.[0]?.date || "" : "";
  const sx0 = 28;
  const sx1 = 602;
  const syBase = 288;
  const syTop = 228;
  const stepX = (sx1 - sx0) / Math.max(1, vel.length - 1);

  const stems = vel
    .map((v, i) => {
      const px = sx0 + i * stepX;
      if (v <= 0) {
        return `<circle cx="${px.toFixed(1)}" cy="${syBase}" r="1.2" fill="${t.dim}" />`;
      }
      const py = syBase - (v / peakVel) * (syBase - syTop);
      const isPeak = v === peakVel;
      return `
        <line x1="${px.toFixed(1)}" y1="${syBase}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${isPeak ? t.accent : t.inkSoft}" stroke-width="${isPeak ? 2 : 1.5}" />
        <circle${isPeak ? ' class="peak-pulse anim"' : ""} cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isPeak ? 4 : 2.8}" fill="${t.accent}" />
      `;
    })
    .join("");

  const extraCss = `
    .live-dot { animation: liveBeat 2s ease-in-out infinite; }
    @keyframes liveBeat { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
    .peak-pulse { animation: pkPulse 2.4s ease-in-out infinite; }
    @keyframes pkPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
  `;

  const peakLabel =
    peakVel > 0 && Math.max(...vel, 0) > 0
      ? `PEAK ${peakVel}/W · ${peakWeekStart ? `WK ${fmtShortDate(peakWeekStart)}` : "52W"}`
      : "NO ACTIVE WEEKS";

  const body = `
    <line x1="0" y1="42" x2="${W}" y2="42" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="42" fill="${t.accent}" />
    <text class="mono accent" x="24" y="26" font-size="11" font-weight="700" letter-spacing="1.5">PLATE 03</text>
    <text class="mono ink" x="100" y="26" font-size="11" font-weight="700" letter-spacing="1.5">/ LIVE TELEMETRY</text>
    <circle class="live-dot anim" cx="468" cy="22" r="3" fill="${t.accent}" />
    <text class="num dim" x="606" y="26" font-size="9.5" letter-spacing="1" text-anchor="end">PUBLIC · ${esc(fetchDate)}</text>

    ${kpiCells}

    <line x1="0" y1="198" x2="${W}" y2="198" stroke="${t.grid}" stroke-width="1" />
    <text class="mono muted" x="24" y="216" font-size="10" letter-spacing="1.2">52-WEEK IMPULSE TRACE (ACTUAL)</text>
    <text class="num accent" x="606" y="216" font-size="10" font-weight="700" letter-spacing="0.8" text-anchor="end">${esc(peakLabel)}</text>
    <line x1="${sx0}" y1="${syBase}" x2="${sx1}" y2="${syBase}" stroke="${t.grid}" stroke-width="1" />
    ${stems}
    <text class="mono dim" x="${sx0}" y="306" font-size="9" letter-spacing="0.9">52W AGO</text>
    <text class="mono dim" x="${sx1}" y="306" font-size="9" letter-spacing="0.9" text-anchor="end">NOW</text>
  `;

  return svgShell(W, H, t, "Live public GitHub telemetry", extraCss, body);
}

function renderLanguages(config, data, mode) {
  const t = config.themes[mode];
  const W = 630;
  const H = 320;
  const langs = data.languages.slice(0, 6);
  const ramp = [t.accent, t.ink, t.inkSoft, t.muted, t.dim, t.borderStrong];

  // Expand percentages to exact 100 circular mosaic dots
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
  const pitch = 23;
  const dots = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const cx = mx + c * pitch + 8;
    const cy = my + r * pitch + 8;
    const delay = ((c + r) * 0.16).toFixed(2);
    dots.push(
      `<circle class="mosaic-dot anim" style="animation-delay:${delay}s" cx="${cx}" cy="${cy}" r="8" fill="${dotColors[i]}" />`
    );
  }

  const rows = langs
    .map((l, i) => {
      const y = 104 + i * 33;
      const rule =
        i > 0
          ? `<line x1="286" y1="${y - 20}" x2="606" y2="${y - 20}" stroke="${t.grid}" stroke-width="1" />`
          : "";
      return `
        ${rule}
        <circle cx="294" cy="${y - 4}" r="4.5" fill="${ramp[i % ramp.length]}" />
        <text class="mono ink" x="310" y="${y}" font-size="13" font-weight="${i === 0 ? "700" : "400"}">${esc(l.name)}</text>
        <text class="num muted" x="518" y="${y}" font-size="11" text-anchor="end">${fmtBytes(l.bytes)}</text>
        <text class="num ${i === 0 ? "accent" : "ink"}" x="606" y="${y}" font-size="13.5" font-weight="700" text-anchor="end">${l.percentage}%</text>
      `;
    })
    .join("");

  const sourceTag = data.languagesSource === "curated" ? "CURATED MIX" : "CODE SHARE";

  const extraCss = `
    .mosaic-dot {
      animation: dotBreath 5.2s ease-in-out infinite;
    }
    @keyframes dotBreath {
      0%, 72%, 100% { opacity: 1; }
      18% { opacity: 0.62; }
    }
  `;

  const body = `
    <line x1="0" y1="42" x2="${W}" y2="42" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="42" fill="${t.accent}" />
    <text class="mono accent" x="24" y="26" font-size="11" font-weight="700" letter-spacing="1.5">PLATE 04</text>
    <text class="mono ink" x="100" y="26" font-size="11" font-weight="700" letter-spacing="1.5">/ LANGUAGES</text>
    <text class="mono dim" x="606" y="26" font-size="9.5" letter-spacing="1.1" text-anchor="end">${sourceTag} · 1 DOT = 1%</text>

    ${dots.join("")}
    <line x1="268" y1="56" x2="268" y2="296" stroke="${t.grid}" stroke-width="1" />

    <text class="mono dim" x="286" y="76" font-size="9.5" letter-spacing="1.1">LANGUAGE</text>
    <text class="mono dim" x="518" y="76" font-size="9.5" letter-spacing="1.1" text-anchor="end">EST.</text>
    <text class="mono dim" x="606" y="76" font-size="9.5" letter-spacing="1.1" text-anchor="end">SHARE</text>
    <line x1="286" y1="84" x2="606" y2="84" stroke="${t.borderStrong}" stroke-width="1" />
    ${rows}
  `;

  return svgShell(W, H, t, "Language dot mosaic", extraCss, body);
}

function renderCadence(config, data, mode) {
  const t = config.themes[mode];
  const W = 1280;
  const H = 292;
  const weeks = data.calendar.weeks.slice(-52);
  const longest = data.calendar.streaks.longest;
  const current = data.calendar.streaks.current;
  const dow = data.calendar.dayOfWeek;
  const peakDay = data.calendar.peakDay;
  const activeDaysCount = weeks.flatMap((w) => w.days).filter((d) => d.count > 0).length;

  const step = 17;
  const mx = 34;
  const my = 92;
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
            `<text class="mono dim" x="${mx + w * step}" y="${my - 18}" font-size="9.5" letter-spacing="1">${months[m]}</text>`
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
        dots.push(`<circle cx="${cx}" cy="${cy}" r="1.65" fill="${t.heat0}" />`);
      } else {
        const ratio = day.count / maxDaily;
        const r = (4.2 + ratio * 2.8).toFixed(2);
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
      <circle class="reticle-ring anim" cx="${peakCoords.cx}" cy="${peakCoords.cy}" r="11" fill="none" stroke="${t.accent}" stroke-width="1.2" />
      <circle cx="${peakCoords.cx}" cy="${peakCoords.cy}" r="14" fill="none" stroke="${t.accent}" stroke-width="0.6" opacity="0.4" />
    `;
  }
  if (longest.length >= 2 && streakMaxW >= streakMinW) {
    const bx1 = mx + streakMinW * step + 2;
    const bx2 = mx + streakMaxW * step + 10;
    const by = my + 7 * step + 6;
    bottomCallout = `
      <path d="M${bx1} ${by}v6h${bx2 - bx1}v-6" fill="none" stroke="${t.accent}" stroke-width="1" />
      <text class="mono accent" x="${((bx1 + bx2) / 2).toFixed(1)}" y="${by + 19}" font-size="9.5" font-weight="700" text-anchor="middle" letter-spacing="0.9">LONGEST · ${longest.length}D (${fmtShortDate(longest.start)}–${fmtShortDate(longest.end)})</text>
    `;
  } else if (peakCoords && peakDay?.count > 0) {
    bottomCallout = `
      <line x1="${peakCoords.cx}" y1="${my + 7 * step + 2}" x2="${peakCoords.cx}" y2="${my + 7 * step + 18}" stroke="${t.accent}" stroke-width="1" stroke-dasharray="2 2" />
      <text class="mono accent" x="${Math.min(780, peakCoords.cx)}" y="${my + 7 * step + 30}" font-size="9.5" font-weight="700" text-anchor="middle" letter-spacing="0.9">PEAK DAY · ${peakDay.count} ON ${fmtShortDate(peakDay.date)}</text>
    `;
  }

  // Right-side actual 7-day stem-and-dot histogram
  const hx0 = 964;
  const hBot = 250;
  const hMaxH = 54;
  const dowLabels = ["S", "M", "T", "W", "T", "F", "S"];
  const dowStems = dow.ratios
    .map((ratio, i) => {
      const bx = hx0 + i * 27;
      const isPeak = dow.labels[i] === dow.peakDay && dow.peakCount > 0;
      const topY = ratio > 0 ? hBot - Math.max(8, Math.round(ratio * hMaxH)) : hBot;
      return `
        ${ratio > 0 ? `<line x1="${bx + 6}" y1="${hBot}" x2="${bx + 6}" y2="${topY}" stroke="${isPeak ? t.accent : t.inkSoft}" stroke-width="${isPeak ? 2.5 : 2}" />` : ""}
        <circle cx="${bx + 6}" cy="${topY}" r="${ratio > 0 ? (isPeak ? 4 : 3) : 1.5}" fill="${isPeak ? t.accent : ratio > 0 ? t.ink : t.dim}" />
        <text class="mono ${isPeak ? "accent" : "dim"}" x="${bx + 6}" y="${hBot + 17}" font-size="9.5" text-anchor="middle">${dowLabels[i]}</text>
      `;
    })
    .join("");

  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const stretchA = renderSprite(CAT_STRETCH_A, 1176, 232, 3.5, catPalette, "frame-a anim");
  const stretchB = renderSprite(CAT_STRETCH_B, 1176, 232, 3.5, catPalette, "frame-b anim");

  const legend = [
    { r: 1.65, c: t.heat0 },
    { r: 3.4, c: t.heat1 },
    { r: 4.5, c: t.heat2 },
    { r: 5.5, c: t.heat3 },
    { r: 6.4, c: t.heat4 },
  ]
    .map((d, i) => `<circle cx="${82 + i * 18}" cy="262" r="${d.r}" fill="${d.c}" />`)
    .join("");

  const extraCss = `
    .reticle-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: ringPulse 2.6s ease-in-out infinite;
    }
    @keyframes ringPulse {
      0%, 100% { transform: scale(1); opacity: 0.9; }
      50% { transform: scale(1.22); opacity: 0.35; }
    }
    .frame-a { animation: strA 3.8s steps(1, end) infinite; }
    .frame-b { animation: strB 3.8s steps(1, end) infinite; }
    @keyframes strA { 0%, 62% { opacity: 1; } 63%, 100% { opacity: 0; } }
    @keyframes strB { 0%, 62% { opacity: 0; } 63%, 100% { opacity: 1; } }
  `;

  const body = `
    <line x1="0" y1="44" x2="${W}" y2="44" stroke="${t.grid}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="44" fill="${t.accent}" />
    <text class="mono accent" x="28" y="27" font-size="11" font-weight="700" letter-spacing="1.6">PLATE 05</text>
    <text class="mono ink" x="108" y="27" font-size="11" font-weight="700" letter-spacing="1.6">/ APERTURE CADENCE</text>
    <text class="num dim" x="910" y="27" font-size="10" letter-spacing="1.1" text-anchor="end">ACTUAL PUBLIC · ${fmtNum(data.calendar.totalContributions)} IN 52W</text>

    ${monthLabels.join("")}
    ${dots.join("")}
    ${highlightRing}
    ${bottomCallout}

    <text class="mono dim" x="34" y="265" font-size="9.5" letter-spacing="0.9">LOW</text>
    ${legend}
    <text class="mono dim" x="172" y="265" font-size="9.5" letter-spacing="0.9">HIGH</text>

    <line x1="936" y1="44" x2="936" y2="${H}" stroke="${t.grid}" stroke-width="1" />

    <text class="mono dim" x="962" y="72" font-size="9.5" letter-spacing="1.1">TOTAL</text>
    <text class="num ink" x="962" y="98" font-size="24" font-weight="700">${fmtNum(data.calendar.totalContributions)}</text>

    <text class="mono dim" x="1116" y="72" font-size="9.5" letter-spacing="1.1">ACTIVE DAYS</text>
    <text class="num accent" x="1116" y="98" font-size="24" font-weight="700">${activeDaysCount}D</text>

    <text class="mono dim" x="962" y="132" font-size="9.5" letter-spacing="1.1">STREAK (CUR / MAX)</text>
    <text class="num ink" x="962" y="158" font-size="22" font-weight="700">${current.length}D / ${longest.length}D</text>

    <text class="mono dim" x="1116" y="132" font-size="9.5" letter-spacing="1.1">PEAK DOW</text>
    <text class="num ink" x="1116" y="158" font-size="22" font-weight="700">${esc(dow.peakDay)}</text>

    <line x1="936" y1="176" x2="${W}" y2="176" stroke="${t.grid}" stroke-width="1" />
    <text class="mono dim" x="962" y="194" font-size="9.5" letter-spacing="1.1">DAY DISTRIBUTION</text>
    <line x1="${hx0 - 4}" y1="${hBot}" x2="${hx0 + 178}" y2="${hBot}" stroke="${t.grid}" stroke-width="1" />
    ${dowStems}

    ${stretchA}
    ${stretchB}
  `;

  return svgShell(W, H, t, "Actual 52-week contribution cadence", extraCss, body);
}

function renderShippedHeading(config, mode) {
  const t = config.themes[mode];
  const W = 1280;
  const H = 56;
  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const peekA = renderSprite(CAT_PEEK_A, 1180, 34, 4, catPalette, "frame-a anim");
  const peekB = renderSprite(CAT_PEEK_B, 1180, 34, 4, catPalette, "frame-b anim");

  const extraCss = `
    .peek-bob { animation: pkRise 5s ease-in-out infinite; }
    @keyframes pkRise { 0%, 100% { transform: translateY(4px); } 45%, 65% { transform: translateY(0px); } }
    .frame-a { animation: pkA 4.2s steps(1, end) infinite; }
    .frame-b { animation: pkB 4.2s steps(1, end) infinite; }
    @keyframes pkA { 0%, 82% { opacity: 1; } 83%, 91% { opacity: 0; } 92%, 100% { opacity: 1; } }
    @keyframes pkB { 0%, 82% { opacity: 0; } 83%, 91% { opacity: 1; } 92%, 100% { opacity: 0; } }
  `;

  const body = `
    <defs>
      <clipPath id="peek-clip"><rect x="1160" y="2" width="96" height="53" /></clipPath>
    </defs>
    <rect x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <text class="mono accent" x="28" y="33" font-size="11" font-weight="700" letter-spacing="1.6">PLATE 06</text>
    <text class="mono ink" x="108" y="33" font-size="11" font-weight="700" letter-spacing="1.6">/ SELECTED SYSTEMS</text>
    <text class="mono dim" x="292" y="33" font-size="10.5" letter-spacing="1.1">${config.projects.length} EXHIBITS</text>
    <g clip-path="url(#peek-clip)">
      <g class="peek-bob anim">${peekA}${peekB}</g>
    </g>
  `;

  return svgShell(W, H, t, "Selected systems heading", extraCss, body);
}

function renderMotif(motif, t, x, y) {
  if (motif === "vault") {
    return `
      <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1">
        <rect x="0" y="0" width="64" height="36" />
        <rect x="8" y="6" width="48" height="24" />
        <rect x="18" y="12" width="28" height="12" stroke="${t.accent}" />
        <circle cx="32" cy="18" r="2" fill="${t.accent}" stroke="none" />
      </g>`;
  }
  if (motif === "tensor") {
    const dots = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        const diag = r === c % 3;
        dots.push(
          `<circle cx="${8 + c * 12}" cy="${6 + r * 12}" r="${diag ? 2.6 : 1.7}" fill="${diag ? t.accent : t.muted}" />`
        );
      }
    }
    return `
      <g transform="translate(${x} ${y})">
        <line x1="8" y1="6" x2="56" y2="30" stroke="${t.accent}" stroke-width="1" opacity="0.65" />
        ${dots.join("")}
      </g>`;
  }
  if (motif === "planes") {
    return `
      <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1">
        <rect x="0" y="2" width="64" height="32" />
        <rect x="16" y="10" width="32" height="16" stroke="${t.accent}" />
        <line x1="0" y1="2" x2="16" y2="10" />
        <line x1="64" y1="2" x2="48" y2="10" />
        <line x1="0" y1="34" x2="16" y2="26" />
        <line x1="64" y1="34" x2="48" y2="26" />
      </g>`;
  }
  return `
    <g transform="translate(${x} ${y})" fill="none" stroke="${t.borderStrong}" stroke-width="1">
      <ellipse cx="32" cy="18" rx="30" ry="15" />
      <ellipse cx="32" cy="18" rx="20" ry="10" />
      <ellipse cx="32" cy="18" rx="10" ry="5" stroke="${t.accent}" />
      <circle cx="32" cy="18" r="2.2" fill="${t.accent}" stroke="none" />
    </g>`;
}

function renderProject(config, data, project, index, mode) {
  const t = config.themes[mode];
  const W = 630;
  const H = 206;
  const idxStr = String(index + 1).padStart(2, "0");
  const stats = data.projects?.[project.id] || { stars: null };
  const langUpper = project.language.toUpperCase();
  const langLabelW = Math.round(langUpper.length * 7.6);
  const langSqX = 602 - langLabelW - 16;
  const starX = langSqX - 18;
  const starText =
    typeof stats.stars === "number"
      ? `<text class="num muted" x="${starX}" y="29" font-size="11" text-anchor="end">★ ${stats.stars}</text>`
      : "";

  const descLines = wrapText(project.description, 58, 2);
  const descSvg = descLines
    .map(
      (line, i) =>
        `<text class="mono ink-soft" x="26" y="${104 + i * 20}" font-size="12.5">${esc(line)}</text>`
    )
    .join("");

  let tagX = 26;
  const tagY = 154;
  const tagSvgs = project.tags
    .slice(0, 3)
    .map((tag) => {
      const label = tag.toUpperCase();
      const tw = Math.round(label.length * 6.8 + 18);
      const out = `
        <rect x="${tagX}" y="${tagY}" width="${tw}" height="24" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
        <text class="mono muted" x="${tagX + tw / 2}" y="${tagY + 16}" font-size="10" text-anchor="middle" letter-spacing="0.6">${esc(label)}</text>
      `;
      tagX += tw + 8;
      return out;
    })
    .join("");

  const extraCss = `
    .spine-pulse {
      animation: spineFade 5.6s ease-in-out infinite;
    }
    @keyframes spineFade {
      0%, 70%, 100% { opacity: 1; }
      35% { opacity: 0.45; }
    }
  `;

  const body = `
    <!-- Signature vertical crimson left spine -->
    <rect class="spine-pulse anim" style="animation-delay:${(index * 0.9).toFixed(1)}s" x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <!-- Subtle top-right chamfer tick -->
    <polygon points="612,0 630,0 630,18" fill="${t.grid}" opacity="0.55" />

    <text class="num accent" x="26" y="29" font-size="10.5" font-weight="700" letter-spacing="1.4">EXHIBIT ${idxStr}</text>
    ${starText}
    <circle cx="${langSqX + 4}" cy="25" r="4" fill="${project.language === "C++" ? t.accent : t.ink}" />
    <text class="mono ink-soft" x="602" y="29" font-size="10.5" text-anchor="end" letter-spacing="0.8">${esc(langUpper)}</text>

    <line x1="26" y1="44" x2="602" y2="44" stroke="${t.grid}" stroke-width="1" />
    <text class="mono ink" x="26" y="76" font-size="22" font-weight="700" letter-spacing="0.4">${esc(project.name)}</text>
    ${descSvg}

    ${tagSvgs}
    ${renderMotif(project.motif, t, 534, 146)}
  `;

  return svgShell(W, H, t, `${project.name} exhibit card`, extraCss, body);
}

function renderLink(config, link, totalLinks, mode) {
  const t = config.themes[mode];
  const W = totalLinks === 1 ? 1280 : totalLinks === 2 ? 630 : 414;
  const H = 68;
  const icon = getIcon(link.slug);

  const extraCss = `
    .arrow-nudge { animation: nudge 3.2s ease-in-out infinite; }
    @keyframes nudge { 0%, 70%, 100% { transform: translate(0px, 0px); } 82% { transform: translate(4px, -2px); } }
  `;

  const body = `
    <rect x="0" y="0" width="3" height="${H}" fill="${t.accent}" />
    <rect x="18" y="17" width="34" height="34" fill="${t.surface}" stroke="${t.grid}" stroke-width="1" />
    <g transform="translate(25 24) scale(${(20 / 24).toFixed(4)})">
      <path d="${icon.path}" fill="${t.accent}" />
    </g>
    <text class="mono ink" x="68" y="32" font-size="13" font-weight="700" letter-spacing="1.6">${esc(link.label)}</text>
    <text class="mono muted" x="68" y="49" font-size="11" letter-spacing="0.5">${esc(link.sublabel)}</text>
    <text class="mono accent arrow-nudge anim" x="${W - 26}" y="40" font-size="19" font-weight="700" text-anchor="end">↗</text>
  `;

  return svgShell(W, H, t, `${link.label} link card`, extraCss, body);
}

function renderFooter(config, mode) {
  const t = config.themes[mode];
  const W = 1280;
  const H = 152;
  const catPalette = { B: t.catBody, S: t.catShade, E: t.eyeHex };
  const topSprockets = sprocketStripHorizontal(6, 18, W - 34, 38, t.bg, t.grid);
  const botSprockets = sprocketStripHorizontal(H - 14, 18, W - 34, 38, t.bg, t.grid);

  // Regal deadpan cat riding a Roomba with pulsing crimson LIDAR dome wall-to-wall
  const catA = renderSprite(CAT_ROOMBA_A, 10, 0, 3, catPalette, "frame-a anim");
  const catB = renderSprite(CAT_ROOMBA_B, 10, 0, 3, catPalette, "frame-b anim");
  const chassisFill = mode === "dark" ? "#1E1E26" : "#1D1C21";
  const chassisTrim = mode === "dark" ? t.inkSoft : "#4E4A45";

  const lintSpecks = [210, 385, 560, 745, 915, 1085]
    .map((lx, i) => `<rect class="lint l-${i} anim" x="${lx}" y="70" width="4" height="3" fill="${i % 2 === 0 ? t.muted : t.dim}" />`)
    .join("");

  const stages = config.footer.stages;
  const stageW = 94;
  const stageGap = 24;
  const stStartX = 468;
  const cmdY = 110;
  const stageSvgs = stages
    .map((label, i) => {
      const sx = stStartX + i * (stageW + stageGap);
      const isInit = i === 0;
      const arrow =
        i < stages.length - 1
          ? `<text class="mono dim" x="${sx + stageW + 12}" y="${cmdY}" font-size="11" text-anchor="middle">→</text>`
          : "";
      return `
        <rect class="st-box st-${i} anim" x="${sx}" y="${cmdY - 18}" width="${stageW}" height="26" fill="${isInit ? t.accent : t.surface}" stroke="${isInit ? t.accent : t.grid}" stroke-width="1" />
        <text class="mono st-lbl st-l-${i} anim" x="${sx + stageW / 2}" y="${cmdY - 1}" font-size="10" font-weight="700" fill="${isInit ? t.accentInk : t.muted}" text-anchor="middle" letter-spacing="1.2">${esc(label.toUpperCase())}</text>
        ${arrow}
      `;
    })
    .join("");

  const extraCss = `
    .roomba-ride {
      transform: translateX(596px);
      animation: roombaPatrol 12s linear -5.5s infinite;
    }
    @keyframes roombaPatrol {
      0%, 100% { transform: translateX(48px); }
      46% { transform: translateX(1152px); }
      50% { transform: translateX(1148px); }
      96% { transform: translateX(48px); }
    }
    .roomba-flip {
      transform-origin: 38px 24px;
      transform: scaleX(1);
      animation: roombaTurn 12s steps(1, end) -5.5s infinite;
    }
    @keyframes roombaTurn {
      0%, 47% { transform: scaleX(1); }
      48%, 97% { transform: scaleX(-1); }
      98%, 100% { transform: scaleX(1); }
    }
    .lidar-dot {
      animation: lidarBlink 1.1s steps(1, end) infinite;
    }
    @keyframes lidarBlink {
      0%, 55% { opacity: 1; }
      56%, 100% { opacity: 0.25; }
    }
    .sweeper {
      animation: sweepSpin 0.4s steps(1, end) infinite;
    }
    @keyframes sweepSpin {
      0%, 49% { transform: scaleX(1); }
      50%, 100% { transform: scaleX(0.4); }
    }
    .roomba-bonk-r { opacity: 0; animation: bonkR 12s steps(1, end) -5.5s infinite; }
    .roomba-bonk-l { opacity: 0; animation: bonkL 12s steps(1, end) -5.5s infinite; }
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
    <defs>
      <clipPath id="footer-stage-clip">
        <rect x="1" y="19" width="${W - 2}" height="58" />
      </clipPath>
    </defs>

    <!-- 35mm film sprocket strips top and bottom -->
    <rect x="1" y="1" width="${W - 2}" height="18" fill="${t.surface}" />
    ${topSprockets}
    <line x1="0" y1="19" x2="${W}" y2="19" stroke="${t.grid}" stroke-width="1" />

    <!-- Patrol strip: deadpan cat riding a Roomba wall-to-wall -->
    <g clip-path="url(#footer-stage-clip)">
      <text class="mono dim" x="28" y="39" font-size="9" letter-spacing="1.2">PATROL // ROOMBA_OS v2.4</text>
      <text class="mono dim" x="1252" y="39" font-size="9" letter-spacing="1.2" text-anchor="end">STATUS: UNBOTHERED</text>

      <line x1="20" y1="73" x2="${W - 20}" y2="73" stroke="${t.grid}" stroke-width="1" stroke-dasharray="3 6" />
      <!-- End bumper wall ticks -->
      <line x1="36" y1="48" x2="36" y2="73" stroke="${t.borderStrong}" stroke-width="2" />
      <line x1="1244" y1="48" x2="1244" y2="73" stroke="${t.borderStrong}" stroke-width="2" />

      ${lintSpecks}

      <!-- Wall bonk sparks -->
      <text class="mono accent roomba-bonk-r anim" x="1234" y="46" font-size="9.5" font-weight="700" text-anchor="end">*bonk*</text>
      <text class="mono accent roomba-bonk-l anim" x="46" y="46" font-size="9.5" font-weight="700">*bonk*</text>

      <g class="roomba-ride anim">
        <g transform="translate(0 28)">
          <g class="roomba-flip anim">
            <!-- Regal deadpan cat -->
            ${catA}
            ${catB}

            <!-- Sleek Roomba deck + crimson LIDAR dome -->
            <rect x="2" y="30" width="72" height="11" rx="2" fill="${chassisFill}" stroke="${t.borderStrong}" stroke-width="1" />
            <rect x="3" y="30" width="70" height="2" fill="${chassisTrim}" />
            <rect x="52" y="26" width="12" height="4" fill="${chassisFill}" stroke="${t.borderStrong}" stroke-width="1" />
            <rect class="lidar-dot anim" x="55" y="24" width="6" height="3" fill="${t.accent}" />
            <!-- Front crimson bumper + sensor slit -->
            <rect x="72" y="32" width="3" height="7" fill="${t.accent}" />
            <!-- Wheels + subtle spinning brush tick -->
            <rect x="12" y="41" width="12" height="4" fill="${t.accent}" opacity="0.85" />
            <rect x="48" y="41" width="12" height="4" fill="${t.accent}" opacity="0.85" />
            <g transform="translate(69 42)">
              <rect class="sweeper anim" x="0" y="0" width="8" height="2" fill="${t.muted}" />
            </g>
          </g>
        </g>
      </g>
    </g>

    <line x1="0" y1="78" x2="${W}" y2="78" stroke="${t.grid}" stroke-width="1" />
    <text class="mono accent" x="28" y="${cmdY}" font-size="14" font-weight="700">$</text>
    <text class="mono ink" x="48" y="${cmdY}" font-size="14">${esc(config.footer.command)}</text>

    ${stageSvgs}

    <rect class="status-dot anim" x="1084" y="${cmdY - 8}" width="7" height="7" fill="${t.accent}" />
    <text class="mono accent" x="1252" y="${cmdY}" font-size="11.5" font-weight="700" text-anchor="end" letter-spacing="1.2">${esc(config.footer.status)}</text>

    <line x1="0" y1="${H - 19}" x2="${W}" y2="${H - 19}" stroke="${t.grid}" stroke-width="1" />
    <rect x="1" y="${H - 18}" width="${W - 2}" height="17" fill="${t.surface}" />
    ${botSprockets}
  `;

  return svgShell(W, H, t, "Darkroom Roomba cat footer", extraCss, body);
}

function pictureTag(name, alt, widthAttr = "100%") {
  return [
    `<picture>`,
    `  <source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg" />`,
    `  <source media="(prefers-color-scheme: light)" srcset="./profile/cards/${name}-light.svg" />`,
    `  <img alt="${esc(alt)}" src="./profile/cards/${name}-dark.svg" width="${widthAttr}" />`,
    `</picture>`,
  ].join("\n");
}

function buildReadme(config) {
  const p = config.projects;
  const linkWidth =
    config.links.length === 1 ? "100%" : `${Math.floor(100 / config.links.length - 1)}%`;

  const projectRows = [];
  for (let i = 0; i < p.length; i += 2) {
    const a = p[i];
    const b = p[i + 1];
    const row = [
      `<a href="${a.url}">${pictureTag(`project-${a.id}`, a.name, "49.5%").replaceAll("\n", "")}</a>`,
    ];
    if (b) {
      row.push(
        `<a href="${b.url}">${pictureTag(`project-${b.id}`, b.name, "49.5%").replaceAll("\n", "")}</a>`
      );
    }
    projectRows.push(`<p align="center">\n  ${row.join("\n  ")}\n</p>`);
  }

  const linkItems = config.links
    .map(
      (l) =>
        `<a href="${l.url}">${pictureTag(`link-${l.id}`, l.label, linkWidth).replaceAll("\n", "")}</a>`
    )
    .join("\n  ");

  return `<!-- Auto-generated by profile/render.mjs — edit profile/config.json instead of editing manually. -->
<p align="center">
  ${pictureTag("hero", `${config.owner.fullName} — ${config.owner.role}`, "100%")}
</p>
<p align="center">
  ${pictureTag("changelog", "Exposure log", "100%")}
</p>
<p align="center">
  ${pictureTag("arsenal", "Arsenal keycap matrix", "100%")}
</p>
<p align="center">
  ${pictureTag("telemetry", "Live public GitHub telemetry", "49.5%").replaceAll("\n", "")}
  ${pictureTag("languages", "Language dot mosaic", "49.5%").replaceAll("\n", "")}
</p>
<p align="center">
  ${pictureTag("cadence", "Actual 52-week contribution cadence", "100%")}
</p>
<p align="center">
  ${pictureTag("shipped-heading", "Selected systems", "100%")}
</p>
${projectRows.join("\n")}
<p align="center">
  ${linkItems}
</p>
<p align="center">
  ${pictureTag("footer", "Darkroom film-advance footer", "100%")}
</p>
`;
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
      outputs.push([`link-${link.id}-${mode}.svg`, renderLink(config, link, config.links.length, mode)]);
    });
    outputs.push([`footer-${mode}.svg`, renderFooter(config, mode)]);
  }

  for (const [filename, svg] of outputs) {
    await fs.writeFile(path.join(CARDS_DIR, filename), svg, "utf8");
  }
  await fs.writeFile(README_PATH, buildReadme(config), "utf8");

  console.log(`[render] Generated ${outputs.length} SVGs in profile/cards/ and updated README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
