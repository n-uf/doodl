// /llms.txt: a plain-text summary of the product for AI tools, then every page with a line about it.
// The words are the SEO hub's final ones (2026-12-24, texts-final.md).
import type { APIRoute } from "astro";
import { PAGES, urlOf } from "../data/pages";
import { NPM_PACKAGES, PACKAGES_ON_NPM, REPO_URL } from "../data/site.mjs";

export const GET: APIRoute = () => {
  const npm = NPM_PACKAGES.join(" and ");
  const lines = [
    "# doodl-notes",
    "",
    `> doodl-notes is a website annotation tool that a developer adds to their own pages with one script tag. A person presses Alt+Shift+D or the + button and highlights text or draws a box, an oval or a pen mark over the page. The mark is the note: a comment box opens beside it and saves as they type. Notes are saved in the browser's localStorage, per page path, and are looked for again by text, element and position after a reload or a change to the page. "Copy for agent" copies them as a Markdown brief for an AI coding agent such as Claude Code, Codex or Cursor, with each note's comment, element, selector, selected and nearby text, what was drawn and whether it was found again, and the notes JSON attached. A share link carries the notes in the link itself, and notes can be downloaded and imported as a .json file.`,
    "",
    "- No backend: nothing to run, no accounts, no paid service. Not a browser extension.",
    "- Live sharing (the doodl-notes-live add-on, a second script tag): real-time collaboration for about ten people on one page's notes. Public Nostr relays only introduce the browsers to each other, and the browsers then connect directly. Anyone who has the link can read, change and delete the notes. The relays see each browser's IP address and the site's origin, but not which page. Google's and Cloudflare's STUN servers and the other people in the session see the IP address too. Some firewalls and VPNs block direct connections. Tested in Chromium only so far.",
    "- Drawing needs a desktop browser with a mouse or trackpad. On a phone, the notes of a share link can be read.",
    `- ${PACKAGES_ON_NPM ? `On npm: ${npm}.` : `Planned npm names, not published yet: ${npm}.`} The API and the notes JSON format are marked "Not yet stable".`,
    `- Source-available under the PolyForm Perimeter License 1.0.1, free to use in your own sites and apps, but not in a competing product. Source: ${REPO_URL}`,
    "- Made by n-uf (https://n-uf.com) and built on the @n-uf/doodl drawing engine (https://doodl.n-uf.com).",
    "",
    "## Pages",
    "",
    ...PAGES.map((page) => `- [${page.title}](${urlOf(page.path)}): ${page.description}`),
  ];
  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
