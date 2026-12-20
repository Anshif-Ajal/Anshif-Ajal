import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = path.join(__dirname, "cards");
const OUT_DIR = path.join(__dirname, "..", "tmp-previews");
const CONFIG_PATH = path.join(__dirname, "config.json");

function chunkPairs(arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += 2) out.push(arr.slice(i, i + 2));
  return out;
}

async function renderSheet(config, mode) {
  const bg = mode === "dark" ? "#0d1117" : "#ffffff";
  const pad = 24;
  const gap = 12;
  const W = 1280 + pad * 2;

  const rows = [
    ["hero"],
    ["changelog"],
    ["arsenal"],
    ["telemetry", "languages"],
    ["cadence"],
    ["shipped-heading"],
    ...chunkPairs(config.projects.map((p) => `project-${p.id}`)),
    config.links.map((l) => `link-${l.id}`),
    ["footer"],
  ];

  let y = pad;
  const composites = [];

  for (const row of rows) {
    let rowH = 0;
    if (row.length === 1) {
      const svgBuf = await fs.readFile(path.join(CARDS_DIR, `${row[0]}-${mode}.svg`));
      const png = await sharp(svgBuf, { density: 96 }).resize({ width: 1280 }).png().toBuffer();
      const pMeta = await sharp(png).metadata();
      composites.push({ input: png, left: pad, top: y });
      rowH = pMeta.height || 0;
    } else {
      const totalGap = gap * (row.length - 1);
      const cellW = Math.floor((1280 - totalGap) / row.length);
      let x = pad;
      for (const name of row) {
        const svgBuf = await fs.readFile(path.join(CARDS_DIR, `${name}-${mode}.svg`));
        const png = await sharp(svgBuf, { density: 96 }).resize({ width: cellW }).png().toBuffer();
        const pMeta = await sharp(png).metadata();
        composites.push({ input: png, left: x, top: y });
        rowH = Math.max(rowH, pMeta.height || 0);
        x += cellW + gap;
      }
    }
    y += rowH + gap;
  }

  const H = y - gap + pad;
  await sharp({
    create: { width: W, height: H, channels: 4, background: bg },
  })
    .composite(composites)
    .png()
    .toFile(path.join(OUT_DIR, `sheet-${mode}.png`));

  // Also save close-up PNG of hero card for inspecting dither polarity & crop
  for (const name of ["hero", "arsenal", "cadence", "footer"]) {
    const svgBuf = await fs.readFile(path.join(CARDS_DIR, `${name}-${mode}.svg`));
    await sharp(svgBuf, { density: 144 }).png().toFile(path.join(OUT_DIR, `${name}-${mode}.png`));
  }

  console.log(`[snapshot] Wrote sheet-${mode}.png (${W}x${H})`);
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  await fs.mkdir(OUT_DIR, { recursive: true });
  await renderSheet(config, "dark");
  await renderSheet(config, "light");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
