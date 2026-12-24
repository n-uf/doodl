/**
 * Contract of the doodl site (docs, comparison, home body): the pieces three builders write in parallel.
 * Server-safe (no React imports), so metadata, sitemap and the page code can share it.
 *
 *   content/doodl/*.md  ──(lib/content.ts)──▶  PageContent  ──(components/site/page-body.tsx, Md)──▶  slots
 *   slots  ──▶  Article / SiteShell (components/site/*)  ──▶  app/(site)/… routes, app/page.tsx (home body)
 */

/** One entry of the left navigation and of the sitemap (the pages that exist and answer 200). */
export interface SitePage {
  /** route, no trailing slash except "/" */
  href: string;
  /** file in apps/web/content/doodl (the reviewed copy, verbatim) */
  file: string;
  /** navigation label: the link text the copy itself uses for this page */
  label: string;
  kind: "home" | "hub" | "guide" | "compare" | "blog";
}

export const SITE_PAGES: readonly SitePage[] = [
  { href: "/", file: "home.md", label: "doodl home and live studio", kind: "home" },
  { href: "/docs", file: "docs.md", label: "doodl documentation", kind: "hub" },
  // the guides in the order of the docs hub's "Guides"
  { href: "/docs/upgrade-from-26", file: "docs-upgrade-from-26.md", label: "Upgrade from 26.x", kind: "guide" },
  { href: "/docs/react-drawing-canvas", file: "docs-react-drawing-canvas.md", label: "React drawing canvas", kind: "guide" },
  { href: "/docs/react-pdf-annotation", file: "docs-react-pdf-annotation.md", label: "Annotate a PDF in React", kind: "guide" },
  { href: "/docs/react-pdf-highlight-text", file: "docs-react-pdf-highlight-text.md", label: "Highlight text in a PDF in React", kind: "guide" },
  { href: "/docs/react-image-annotation", file: "docs-react-image-annotation.md", label: "Annotate an image in React", kind: "guide" },
  { href: "/docs/drawing-json-format", file: "docs-drawing-json-format.md", label: "Save a canvas drawing as JSON", kind: "guide" },
  { href: "/compare/react-pdf-annotation-libraries", file: "compare-react-pdf-annotation-libraries.md", label: "React PDF annotation libraries compared", kind: "compare" },
  // the left panel lists the blog's index in a group of its own; the articles are linked from there and from /docs
  { href: "/blog", file: "blog.md", label: "doodl blog", kind: "blog" },
  { href: "/blog/annotate-a-web-page-with-javascript", file: "blog-annotate-a-web-page-with-javascript.md", label: "Annotate a web page with JavaScript", kind: "blog" },
  { href: "/blog/how-to-annotate-a-website", file: "blog-how-to-annotate-a-website.md", label: "How to annotate a website", kind: "blog" },
];

/** Reserved by the SEO plan: never built, never linked, never in the sitemap. Documentation only: no code reads this list. */
export const RESERVED_PATHS = ["/docs/highlight-text-in-pdf-javascript"] as const;

export interface TocItem {
  /** anchor id of the h2 */
  id: string;
  /** the h2 text, plain */
  title: string;
}

/** Which live demo a page shows under its intro (placeholder-free: real Doodl instances, lazy-loaded). */
export type DemoKind = "text" | "pdf" | "json";

/** Page-to-demo map (the copy's "Demo slot" notes). */
export const DEMOS: Readonly<Record<string, DemoKind>> = {
  "/docs/react-pdf-highlight-text": "pdf",
  "/docs/react-pdf-annotation": "pdf",
  "/docs/react-drawing-canvas": "text",
  "/docs/drawing-json-format": "json",
};
