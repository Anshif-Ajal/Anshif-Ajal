import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = path.join(__dirname, "cards");

const FORBIDDEN_PATTERNS = [
  { name: "<script>", re: /<script\b/i },
  { name: "<foreignObject>", re: /<foreignObject\b/i },
  { name: "SMIL <animate>", re: /<animate(Transform|Motion|Color)?\b/i },
  { name: "<set>", re: /<set\b/i },
  { name: "<image>", re: /<image\b/i },
  { name: "inline event handler", re: /\son[a-z]+\s*=/i },
  { name: "javascript: URI", re: /javascript:/i },
  { name: "@import rule", re: /@import\b/i },
  { name: "remote url()", re: /url\(\s*['"]?https?:/i },
];

/** Lightweight strict XML tag balance + attribute syntax checker (zero deps). */
function checkWellFormedXml(xml) {
  const errors = [];
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    errors.push("Missing XML declaration");
  }
  // Check bare unescaped ampersands
  const stripped = xml.replace(/<style>[\s\S]*?<\/style>/g, "");
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(stripped)) {
    errors.push("Unescaped '&' in XML");
  }

  const stack = [];
  const tokenRe = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([a-zA-Z0-9:_-]+)\s*>|<([a-zA-Z0-9:_-]+)((?:\s+[^<>]*?)?)(\/?)>/g;
  let m;
  while ((m = tokenRe.exec(stripped)) !== null) {
    if (m[1]) {
      const closeTag = m[1];
      const top = stack.pop();
      if (top !== closeTag) {
        errors.push(`Mismatched closing tag </${closeTag}> (expected </${top || "EOF"}>)`);
        break;
      }
    } else if (m[2]) {
      const tag = m[2];
      const attrs = m[3] || "";
      const selfClose = m[4] === "/";
      // Check for raw unescaped quotes inside double-quoted attribute values
      const attrRe = /([a-zA-Z0-9:_-]+)\s*=\s*"([^"]*)"/g;
      let remainder = attrs;
      let am;
      while ((am = attrRe.exec(attrs)) !== null) {
        remainder = remainder.replace(am[0], "");
      }
      if (remainder.trim().length > 0) {
        errors.push(`Malformed attributes on <${tag}>: ${remainder.trim()}`);
      }
      if (!selfClose) stack.push(tag);
    }
  }
  if (stack.length > 0) {
    errors.push(`Unclosed tags: ${stack.join(", ")}`);
  }
  return errors;
}

async function main() {
  const files = (await fs.readdir(CARDS_DIR)).filter((f) => f.endsWith(".svg")).sort();
  if (files.length === 0) {
    throw new Error("No SVG files found in profile/cards/");
  }

  let failed = 0;
  for (const file of files) {
    const content = await fs.readFile(path.join(CARDS_DIR, file), "utf8");
    const issues = [...checkWellFormedXml(content)];

    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(content)) issues.push(`Forbidden ${rule.name}`);
    }

    // Reject external URLs other than standard SVG xmlns
    const urlMatches = content.match(/https?:\/\/[^\s"'<>)]+/g) || [];
    for (const u of urlMatches) {
      if (u !== "http://www.w3.org/2000/svg") {
        issues.push(`External URL found: ${u}`);
      }
    }

    if (!/viewBox="0 0 \d+ \d+"/.test(content)) {
      issues.push("Missing valid viewBox");
    }
    if (!content.includes("prefers-reduced-motion: reduce")) {
      issues.push("Missing prefers-reduced-motion media query");
    }

    const kb = (Buffer.byteLength(content, "utf8") / 1024).toFixed(1);
    if (issues.length > 0) {
      failed++;
      console.error(`[FAIL] ${file} (${kb} KB): ${issues.join("; ")}`);
    } else {
      console.log(`[PASS] ${file} (${kb} KB)`);
    }
  }

  if (failed > 0) {
    process.exit(1);
  }
  console.log(`\n[verify] All ${files.length} SVG cards passed validation.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
