// Every indexable page: its head text, and its line in llms.txt and the sitemap.
// The titles and descriptions are the SEO hub's final words (2026-12-24).
import { SITE_URL } from "./site.mjs";

export interface PageInfo {
  path: string;
  /** the name in the breadcrumb */
  label: string;
  title: string;
  description: string;
}

export const HOME: PageInfo = {
  path: "/",
  label: "doodl-notes",
  title: "Website annotation tool in one script tag | doodl-notes",
  description: "doodl-notes is a website annotation tool for pages you run. Draw on a page, type notes and copy them for an AI coding agent. No backend, no accounts.",
};

export const INSTALL: PageInfo = {
  path: "/install/",
  label: "Install",
  title: "Add notes to a website: install doodl-notes",
  description: "Add notes to a website you run: one script tag is enough. Choose the options, copy the tag, download the files. Also for React, bundlers and Live.",
};

export const PAGES: readonly PageInfo[] = [HOME, INSTALL];

export const urlOf = (path: string): string => new URL(path, SITE_URL).href;
