// /llms.txt: a plain-text summary of the product for AI tools, then every page with a line about it.
// The words are the SEO hub's final ones (2026-12-20).
import type { APIRoute } from "astro";
import { DEMO, HOME, INSTALL, LIVE, urlOf } from "../data/pages";
import { REPO_URL } from "../data/site.mjs";

export const GET: APIRoute = () => {
  const lines = [
    "# doodl-notes",
    "",
    `> doodl-notes is a website annotation tool that a developer adds to their own pages with one script tag. A person presses Alt+Shift+D or the + button and draws a highlight, a box, an oval or a pen mark over the live page. The mark is the note: a comment box opens beside it and saves as they type. Notes are saved in the browser's localStorage, per page path, and are found again by text, element and position after a reload or a small page change. "Copy for agent" copies them as a Markdown brief for an AI coding agent, with each note's comment, element, selector, selected and nearby text, what was drawn and whether it was found again, and the notes JSON attached. A share link carries the notes in the link itself, and notes can be downloaded and imported as a .json file.`,
    "",
    "- Live sharing (the doodl-notes-live add-on): several people work on one page's notes at the same time. Public Nostr relays only introduce the browsers to each other, and the browsers then connect directly. Anyone who has the link can read and change the notes. The relays, public STUN servers and the other people in the session see each browser's IP address.",
    "- Desktop browsers only: drawing needs a mouse or trackpad.",
    "- No accounts, no hosted service, and not a browser extension.",
    "- Planned npm names, not published yet: @n-uf/doodl-notes and @n-uf/doodl-notes-live. The API and the notes JSON format are marked \"Not yet stable\".",
    `- Source-available under the PolyForm Perimeter License 1.0.1, free to use in your own sites and apps. Source: ${REPO_URL}`,
    "- Made by n-uf (https://n-uf.com) and built on the @n-uf/doodl drawing engine (https://doodl.n-uf.com).",
    "",
    "## Pages",
    "",
    ...[HOME, INSTALL, LIVE].map((page) => `- [${page.title}](${urlOf(page.path)}): ${page.description}`),
    `- [${DEMO.label}](${urlOf(DEMO.path)}): ${DEMO.summary}`,
  ];
  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
