import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CARDS_DIR = path.join(__dirname, "cards");
const CONFIG_PATH = path.join(__dirname, "config.json");
const PORT = Number(process.env.PORT || 4321);

function getCardOrder(config) {
  return [
    "hero",
    "changelog",
    "arsenal",
    ["telemetry", "languages"],
    "cadence",
    "shipped-heading",
    ...chunkPairs(config.projects.map((p) => `project-${p.id}`)),
    config.links.map((l) => `link-${l.id}`),
    "footer",
  ];
}

function chunkPairs(arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += 2) {
    out.push(arr.slice(i, i + 2));
  }
  return out;
}

function renderRows(order, mode) {
  return order
    .map((entry) => {
      if (Array.isArray(entry)) {
        const cols = entry
          .map(
            (name) =>
              `<img src="/cards/${name}-${mode}.svg" alt="${name} ${mode}" />`
          )
          .join("");
        return `<div class="row row-split" style="grid-template-columns: repeat(${entry.length}, minmax(0, 1fr))">${cols}</div>`;
      }
      return `<div class="row"><img src="/cards/${entry}-${mode}.svg" alt="${entry} ${mode}" /></div>`;
    })
    .join("\n");
}

function buildHtml(config) {
  const order = getCardOrder(config);
  const darkStack = renderRows(order, "dark");
  const lightStack = renderRows(order, "light");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${config.owner.headerName} — Profile Card Preview</title>
  <style>
    :root {
      color-scheme: dark;
      --ui-bg: #050506;
      --ui-bar: #0c0c0f;
      --ui-border: #202026;
      --ui-ink: #f4f4f1;
      --ui-muted: #84848c;
      --ui-accent: ${config.themes.dark.accent};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--ui-bg);
      color: var(--ui-ink);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 20px;
      background: rgba(12, 12, 15, 0.94);
      border-bottom: 1px solid var(--ui-border);
      backdrop-filter: blur(8px);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      letter-spacing: 0.1em;
    }
    .dot {
      width: 8px;
      height: 8px;
      background: var(--ui-accent);
      display: inline-block;
    }
    .controls {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    button {
      appearance: none;
      border: 1px solid var(--ui-border);
      background: #121216;
      color: var(--ui-muted);
      padding: 6px 12px;
      font: inherit;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
    }
    button:hover { color: var(--ui-ink); border-color: #3a3a44; }
    button.active {
      background: var(--ui-accent);
      color: #070708;
      border-color: var(--ui-accent);
      font-weight: 700;
    }
    main {
      padding: 28px 20px 60px;
      margin: 0 auto;
      max-width: 1920px;
    }
    .stage {
      display: grid;
      gap: 28px;
    }
    .stage.stacked {
      max-width: 960px;
      margin: 0 auto;
      grid-template-columns: 1fr;
    }
    .stage.side-by-side {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
    .stage.dark-only .panel-light,
    .stage.light-only .panel-dark {
      display: none;
    }
    .stage.dark-only,
    .stage.light-only {
      max-width: 960px;
      margin: 0 auto;
      grid-template-columns: 1fr;
    }
    .panel {
      border: 1px solid var(--ui-border);
      padding: 18px;
    }
    .panel-dark { background: #0d1117; }
    .panel-light { background: #ffffff; border-color: #d0d7de; }
    .panel-label {
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      margin-bottom: 12px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--ui-border);
    }
    .panel-light .panel-label { color: #24292f; border-color: #d8dee4; }
    .panel-dark .panel-label { color: #9aa2ad; border-color: #21262d; }
    .stack { display: flex; flex-direction: column; gap: 10px; }
    .row { width: 100%; }
    .row-split { display: grid; gap: 12px; }
    img { width: 100%; height: auto; display: block; }
    @media (max-width: 980px) {
      .stage.side-by-side { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand"><span class="dot"></span><span>${config.owner.username} / PROFILE CARDS PREVIEW</span></div>
    <div class="controls" id="controls">
      <button data-mode="side-by-side" class="active">Side-by-Side</button>
      <button data-mode="stacked">Stacked</button>
      <button data-mode="dark-only">Dark Only</button>
      <button data-mode="light-only">Light Only</button>
    </div>
  </header>
  <main>
    <section class="stage side-by-side" id="stage">
      <div class="panel panel-dark">
        <div class="panel-label"><span>GitHub Dark</span><span>#0d1117 host canvas</span></div>
        <div class="stack">${darkStack}</div>
      </div>
      <div class="panel panel-light">
        <div class="panel-label"><span>GitHub Light</span><span>#ffffff host canvas</span></div>
        <div class="stack">${lightStack}</div>
      </div>
    </section>
  </main>
  <script>
    const stage = document.getElementById("stage");
    const buttons = document.querySelectorAll("#controls button");
    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode;
        stage.className = "stage " + mode;
        buttons.forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");

  try {
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(buildHtml(config));
      return;
    }

    if (url.pathname.startsWith("/cards/")) {
      const filename = path.basename(url.pathname);
      if (!filename.endsWith(".svg")) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const filePath = path.join(CARDS_DIR, filename);
      const data = await fs.readFile(filePath);
      res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8" });
      res.end(data);
      return;
    }

    if (url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, root: path.basename(ROOT) }));
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(err.message);
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[preview] Listening on http://localhost:${PORT}`);
});
