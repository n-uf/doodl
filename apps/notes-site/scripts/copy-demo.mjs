// Copy the hosted demo into the site: packages/doodl-notes-demo/dist/ -> public/demo/, with the site's own head tags in
// place of the page's `<!-- site-head -->` marker and a link back to the site in place of `<!-- site-home -->`. Runs
// before every `dev` and `build` (package.json), after the demo's own build.
//
// The demo's title and description are the package's: they are read here for the social card, never changed. The build
// fails when a marker is missing (or there twice), or when the page has begun to carry a tag this script adds, so the
// demo can't ship without its canonical or with two of them.
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ANALYTICS_INLINE, ANALYTICS_SRC, ICONS, ORG, SHARE_IMAGE, SITE_NAME, SITE_URL, jsonLd } from "../src/data/site.mjs";
import { FRAME_NAME, framed } from "../src/phone/framed.mjs";

export const MARKER = "<!-- site-head -->";
export const HOME_MARKER = "<!-- site-home -->";
export const DEMO_URL = `${SITE_URL}/demo/`;

/** @param {string} text */
const attr = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** @param {string} text */
const plain = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();

/**
 * The page with the site's head tags in place of the marker.
 * @param {string} html
 */
export function injectHead(html) {
  const count = html.split(MARKER).length - 1;
  if (count !== 1) throw new Error(`copy-demo: expected one ${MARKER} in the demo's index.html, found ${count}`);
  const end = html.indexOf("</head>");
  if (end < 0) throw new Error("copy-demo: the demo's index.html has no </head>");
  const head = html.slice(0, end);
  if (!head.includes(MARKER)) throw new Error(`copy-demo: ${MARKER} is not inside the demo's <head>`);
  for (const [what, pattern] of /** @type {[string, RegExp][]} */ ([
    ["a canonical link", /<link[^>]+rel=["']?canonical/i],
    ["a robots tag", /<meta[^>]+name=["']?robots/i],
    ["Open Graph tags", /<meta[^>]+property=["']?og:/i],
    ["Twitter tags", /<meta[^>]+name=["']?twitter:/i],
    ["an icon", /<link[^>]+rel=["']?(shortcut )?icon/i],
  ])) {
    if (pattern.test(head)) throw new Error(`copy-demo: the demo already has ${what}; the site adds its own`);
  }
  const title = plain(/<title>([^<]+)<\/title>/.exec(head)?.[1] ?? "");
  const description = plain(/<meta name="description" content="([^"]+)"/.exec(head)?.[1] ?? "");
  if (!title || !description) throw new Error("copy-demo: the demo's title or description was not found");

  const structured = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${DEMO_URL}#webpage`, url: DEMO_URL, name: title, description, inLanguage: "en", isPartOf: { "@id": `${SITE_URL}/#website` }, publisher: { "@id": ORG["@id"] } },
      { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: `${SITE_URL}/`, publisher: { "@id": ORG["@id"] } },
      ORG,
    ],
  };
  const tags = [
    `<link rel="canonical" href="${DEMO_URL}">`,
    `<meta name="robots" content="index, follow">`,
    ...ICONS.map((i) => `<link rel="${i.rel}" href="${i.href}" type="${i.type}" sizes="${i.sizes}">`),
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${attr(SITE_NAME)}">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:url" content="${DEMO_URL}">`,
    `<meta property="og:image" content="${attr(SHARE_IMAGE.url)}">`,
    `<meta property="og:image:width" content="${SHARE_IMAGE.width}">`,
    `<meta property="og:image:height" content="${SHARE_IMAGE.height}">`,
    `<meta property="og:image:alt" content="${attr(SHARE_IMAGE.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(description)}">`,
    `<meta name="twitter:image" content="${attr(SHARE_IMAGE.url)}">`,
    `<script type="application/ld+json">${jsonLd(structured)}</script>`,
    `<script>${ANALYTICS_INLINE}</script>`,
    `<script>(${framed})(window,${JSON.stringify(FRAME_NAME)})</script>`,
    `<script defer src="${ANALYTICS_SRC}"></script>`,
  ];
  // A function, so a `$` in the tags is not read as a replacement pattern.
  return html.replace(MARKER, () => tags.join("\n"));
}

/**
 * The page with a link back to the site in place of the strip's marker. The link is the site's to add: the demo itself
 * works under any address, where "/" is something else.
 * @param {string} html
 */
export function injectHome(html) {
  const count = html.split(HOME_MARKER).length - 1;
  if (count !== 1) throw new Error(`copy-demo: expected one ${HOME_MARKER} in the demo's index.html, found ${count}`);
  return html.replace(HOME_MARKER, () => `<a class="strip-home" href="/"><span aria-hidden="true">←</span> ${attr(SITE_NAME)}</a>`);
}

/**
 * @param {string} from the demo's dist folder
 * @param {string} to the site's public/demo folder (replaced)
 */
export async function copyDemo(from, to) {
  if (!existsSync(join(from, "index.html"))) throw new Error(`copy-demo: ${from}/index.html is missing; build @n-uf/doodl-notes-demo first`);
  // Everything that can fail on the page's content comes before the old copy is taken away.
  const html = injectHome(injectHead(await readFile(join(from, "index.html"), "utf8")));
  await rm(to, { recursive: true, force: true });
  await cp(from, to, { recursive: true });
  await writeFile(join(to, "index.html"), html);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const app = join(dirname(fileURLToPath(import.meta.url)), "..");
  const to = join(app, "public/demo");
  await copyDemo(join(app, "../../packages/doodl-notes-demo/dist"), to);
  console.log(`demo copied: ${to}`);
}
