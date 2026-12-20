import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = path.join(__dirname, "cards");
const OUT_DIR = path.join(__dirname, "..", "tmp-previews");
const CONFIG_PATH = path.join(__dirname, "config.json");

function getOrder(config) {
  return [
    "hero",
    "changelog",
    "arsenal",
    "telemetry",
    "languages",
    "cadence",
    "shipped-heading",
    ...config.projects.map((p) => `project-${p.id}`),
    ...config.links.map((l) => `link-${l.id}`),
    "footer",
  ];
}

async function renderSheet(config, mode, targetW, suffix) {
  const bg = mode === "dark" ? "#0d1117" : "#ffffff";
  const pad = Math.round(targetW * 0.03);
  const gap = Math.round(targetW * 0.015);
  const W = targetW + pad * 2;
  const order = getOrder(config);

  let y = pad;
  const composites = [];
  for (const name of order) {
    const svgBuf = await fs.readFile(path.join(CARDS_DIR, `${name}-${mode}.svg`));
    const png = await sharp(svgBuf, { density: 144 }).resize({ width: targetW }).png().toBuffer();
    const pMeta = await sharp(png).metadata();
    composites.push({ input: png, left: pad, top: y });
    y += (pMeta.height || 0) + gap;
  }

  const H = y - gap + pad;
  await sharp({
    create: { width: W, height: H, channels: 4, background: bg },
  })
    .composite(composites)
    .png()
    .toFile(path.join(OUT_DIR, `sheet-${suffix}-${mode}.png`));
  console.log(`[snapshot] Wrote sheet-${suffix}-${mode}.png (${W}x${H})`);
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  await fs.mkdir(OUT_DIR, { recursive: true });
  await renderSheet(config, "dark", 880, "desktop");
  await renderSheet(config, "light", 880, "desktop");
  await renderSheet(config, "dark", 360, "mobile");
  await renderSheet(config, "light", 360, "mobile");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
