// Every indexable page: its head text, and its line in llms.txt and the sitemap.
// The titles and descriptions are the SEO hub's final words (2026-12-20). Titles stay within 60 characters,
// descriptions between 120 and 155.
import { SITE_URL } from "./site.mjs";

export interface PageInfo {
  path: string;
  /** the name in the navigation, the breadcrumb and llms.txt */
  label: string;
  title: string;
  description: string;
}

export const HOME: PageInfo = {
  path: "/",
  label: "doodl-notes",
  title: "Website annotation tool in one script tag | doodl-notes",
  description: "doodl-notes is a website annotation tool for pages you run: add a script tag, draw on the live page, type a note, copy it all for an AI coding agent.",
};

export const INSTALL: PageInfo = {
  path: "/install/",
  label: "Install",
  title: "Add notes to a website: install doodl-notes",
  description: "How to add notes to a website you run: the doodl-notes script tag and its options, the bundler and React entries, and the two add-ons.",
};

export const LIVE: PageInfo = {
  path: "/live/",
  label: "Live",
  title: "Live sharing for page notes | doodl-notes",
  description: "Work on one page's notes together, browser to browser: start a Live session in doodl-notes, send the link, and see who can read and change the notes.",
};

/** The hosted demo: its page, title and description belong to packages/doodl-notes-demo (scripts/copy-demo.mjs). */
export const DEMO = {
  path: "/demo/",
  label: "Demo",
  summary: "A sample page with doodl-notes on it, to draw notes on. It has Live sharing and the “Use on another site” add-on, and nothing to install.",
};

export const urlOf = (path: string): string => new URL(path, SITE_URL).href;
