#!/usr/bin/env node
/**
 * Regenerates the share image (Open Graph / Twitter card) of every inner page of the site:
 * public/og/<slug>.png, 1200x630, palette PNG under 300 KB. The home keeps public/og.png (made separately).
 *
 *   cd apps/web && npm run og        (or: node scripts/og-images.mjs)
 *
 * The page list is read from lib/site-types.ts (SITE_PAGES, parsed as text: no TypeScript is imported) and each
 * page's h1 from the "- h1:" line of its content/doodl/<file>, so a changed title is picked up by re-running this.
 * Bump the `?v=` of the image URL in lib/page-metadata.ts when you regenerate, so social caches refetch.
 *
 * Tools: headless Chrome through playwright-core, and sharp for the palette PNG. Neither is a dependency of this
 * app: both are looked up in the pnpm store the monorepo already has (node_modules/.pnpm/node_modules, where pnpm
 * hoists them, or a versioned folder in node_modules/.pnpm). playwright-core can also come from
 * PLAYWRIGHT_CORE_DIR (default /opt/projects/claude/seo/node_modules/playwright-core). Chrome: CHROME_PATH or the
 * macOS default.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(WEB, "public", "og");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MAX_BYTES = 300 * 1024;

/** Find a package from the app, then the repo's pnpm store (hoisted folder, then a versioned one). */
function load(name, extraDirs = []) {
  const bases = [WEB];
  for (let dir = WEB, i = 0; i < 6; i += 1, dir = dirname(dir)) {
    const store = join(dir, "node_modules", ".pnpm");
    if (!existsSync(store)) continue;
    bases.push(join(store, "node_modules"));
    for (const entry of readdirSync(store)) {
      if (entry.startsWith(`${name}@`)) bases.push(join(store, entry, "node_modules"));
    }
  }
  const tried = [];
  for (const base of bases) {
    try {
      return createRequire(join(base, "noop.js"))(name);
    } catch {
      tried.push(base);
    }
  }
  for (const dir of extraDirs) {
    try {
      return createRequire(join(dir, "noop.js"))(dir);
    } catch {
      tried.push(dir);
    }
  }
  throw new Error(`cannot resolve ${name}; looked in:\n  ${tried.join("\n  ")}`);
}

const sharp = load("sharp");
const { chromium } = load("playwright-core", [process.env.PLAYWRIGHT_CORE_DIR || "/opt/projects/claude/seo/node_modules/playwright-core"]);

/** SITE_PAGES entries without the home: [{ href, file, kind }]. */
function pages() {
  const src = readFileSync(join(WEB, "lib", "site-types.ts"), "utf8");
  const block = src.slice(src.indexOf("SITE_PAGES"), src.indexOf("];", src.indexOf("SITE_PAGES")));
  const out = [];
  for (const m of block.matchAll(/\{\s*href:\s*"([^"]+)",\s*file:\s*"([^"]+)"[^}]*?kind:\s*"([^"]+)"/g)) {
    if (m[1] !== "/") out.push({ href: m[1], file: m[2], kind: m[3] });
  }
  if (out.length === 0) throw new Error("no pages found in lib/site-types.ts");
  return out;
}

function h1Of(file) {
  const md = readFileSync(join(WEB, "content", "doodl", file), "utf8");
  const m = md.match(/^- h1:\s*(.+?)\s*$/m);
  if (!m) throw new Error(`${file}: no "- h1:" line`);
  return m[1].replace(/`/g, "");
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const KIND_LABEL = { hub: "Documentation", guide: "Documentation", compare: "Comparison", blog: "Blog" };

/** Tokens: components/studio/studio.css, [data-space=dusk] and the .app background (light theme, no shade). */
function html(h1, kind) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
:root{--g0:#8d5a88;--g1:#b4689f;--g2:#b4625a;--g3:#7b5aa6;--ink:#1c1a1e;--mute:#6c6676;--glass:rgba(255,255,255,.64);--glassline:rgba(255,255,255,.7)}
html,body{width:1200px;height:630px;overflow:hidden}
body{position:relative;font-family:ui-sans-serif,-apple-system,"SF Pro Text","Inter","Segoe UI",Roboto,sans-serif;color:var(--ink);
  background:radial-gradient(60% 70% at 8% 6%,var(--g1) 0,transparent 62%),radial-gradient(60% 60% at 98% 22%,var(--g2) 0,transparent 62%),radial-gradient(80% 70% at 45% 108%,var(--g3) 0,transparent 70%),var(--g0)}
.card{position:absolute;left:56px;top:48px;width:1088px;height:534px;border-radius:36px;padding:44px 56px 40px;display:flex;flex-direction:column;
  background:var(--glass);backdrop-filter:blur(24px) saturate(1.6);box-shadow:0 18px 50px rgba(40,16,56,.28),inset 0 0 0 1.5px var(--glassline)}
.wm{display:flex;align-items:center;gap:14px;font-weight:700;font-size:34px;letter-spacing:-.02em;line-height:1}
.wm svg{width:46px;height:46px;display:block}
.mid{flex:1;min-height:0;display:flex;align-items:center}
h1{width:100%;font-weight:700;letter-spacing:-.035em;line-height:1.08;text-wrap:balance;overflow-wrap:break-word}
.foot{display:flex;justify-content:space-between;align-items:center;font-size:26px;font-weight:600;color:var(--mute);letter-spacing:-.005em}
.foot .k{padding:7px 18px;border-radius:999px;background:rgba(255,255,255,.7);box-shadow:inset 0 0 0 1px var(--glassline);color:#7a3a72;font-size:22px}
</style></head><body><div class="card">
<div class="wm"><svg viewBox="0 0 22 22" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd0e6"/><stop offset="1" stop-color="#ffb8a3"/></linearGradient></defs><rect width="22" height="22" rx="7" fill="url(#g)"/><path d="M4.5 14.5c2-5.2 3.8-6.2 5-3.6 1 2.2 1.4 4.4 3.2 2.8 1.6-1.6 2.2-5.6 4.8-4" fill="none" stroke="#5a2a4e" stroke-width="1.9" stroke-linecap="round"/></svg><span>doodl</span></div>
<div class="mid"><h1 id="t">${esc(h1)}</h1></div>
<div class="foot"><span>doodl.n-uf.com</span><span class="k">${esc(kind)}</span></div>
</div></body></html>`;
}

/** Largest font size (px) at which the h1 takes at most 3 lines and stays inside its box. Returns the size used. */
async function fit(page) {
  return page.evaluate(() => {
    const t = document.getElementById("t");
    const box = t.parentElement;
    for (let size = 92; size >= 36; size -= 2) {
      t.style.fontSize = `${size}px`;
      const lines = Math.round(t.getBoundingClientRect().height / (size * 1.08));
      if (lines <= 3 && t.scrollWidth <= t.clientWidth && t.getBoundingClientRect().height <= box.clientHeight) return { size, lines };
    }
    return { size: 36, lines: 0 };
  });
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const p of pages()) {
    // blog pages keep their folder in the name (blog-<article>.png) so they cannot clash with a docs page
    const parts = p.href.split("/").filter(Boolean);
    const slug = parts[0] === "blog" ? parts.join("-") : parts.pop();
    const h1 = h1Of(p.file);
    await page.setContent(html(h1, KIND_LABEL[p.kind] ?? "Documentation"));
    await page.evaluate(() => document.fonts.ready);
    const { size, lines } = await fit(page);
    const raw = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1200, height: 630 } });
    let buf;
    for (const colours of [256, 192, 128, 64]) {
      buf = await sharp(raw).png({ palette: true, colours, quality: 100, effort: 10, dither: 1 }).toBuffer();
      if (buf.length < MAX_BYTES) break;
    }
    const meta = await sharp(buf).metadata();
    writeFileSync(join(OUT, `${slug}.png`), buf);
    const ok = meta.width === 1200 && meta.height === 630 && buf.length < MAX_BYTES && lines > 0;
    if (!ok) failed = true;
    console.log(`${ok ? "ok  " : "FAIL"} og/${slug}.png ${meta.width}x${meta.height} ${(buf.length / 1024).toFixed(0)} KB, h1 ${size}px/${lines} lines: ${h1}`);
  }
} finally {
  await browser.close();
}
if (failed) process.exit(1);
