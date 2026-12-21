// @ts-check
/**
 * The site's address, its shared head values and the n-uf Organization node. Plain JavaScript, so the Astro pages and
 * scripts/copy-demo.mjs (which writes the same tags into the hosted demo) read one source.
 */

export const SITE_URL = "https://doodl-notes.n-uf.com";
export const SITE_NAME = "doodl-notes";

export const REPO_URL = "https://github.com/n-uf/doodl";
export const LICENSE_URL = "https://github.com/n-uf/doodl/blob/main/LICENSE";

/** The share card, public/og.png (scripts/render-assets.mjs). Raise `?v=` when it changes: networks cache it by address. */
export const SHARE_IMAGE = {
  url: `${SITE_URL}/og.png?v=1`,
  width: 1200,
  height: 630,
  alt: "doodl-notes: a sentence on a web page with a highlight, an oval and two numbered notes",
};

/** The icons of every page (scripts/render-assets.mjs draws them all from public/favicon.svg). */
export const ICONS = [
  { rel: "icon", href: "/favicon.svg?v=1", type: "image/svg+xml", sizes: "any" },
  { rel: "icon", href: "/favicon.ico?v=1", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
  { rel: "icon", href: "/favicon-96.png?v=1", type: "image/png", sizes: "96x96" },
  { rel: "icon", href: "/favicon-192.png?v=1", type: "image/png", sizes: "192x192" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=1", type: "image/png", sizes: "180x180" },
];

/** n-uf, who makes doodl-notes: the same node id on every n-uf site. */
export const ORG = {
  "@type": "Organization",
  "@id": "https://n-uf.com/#org",
  name: "n-uf",
  url: "https://n-uf.com",
  sameAs: ["https://github.com/n-uf"],
};

/**
 * Vercel Web Analytics (cookieless), as Vercel's plain-HTML snippet, the same on every page and on the demo. It may
 * send the page's address only without its query and its fragment: a share link carries notes after the `#`, and a Live
 * link the session's key. An event whose address can't be read is dropped. The script is served by Vercel, so on a
 * local build its address answers 404.
 */
export const ANALYTICS_INLINE =
  'window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};window.va("beforeSend",function(e){try{var u=new URL(e.url);u.search="";u.hash="";return Object.assign({},e,{url:u.toString()})}catch(_){return null}});';
export const ANALYTICS_SRC = "/_vercel/insights/script.js";

/**
 * JSON for a `<script type="application/ld+json">` body, with `<` escaped so the data can never close the tag.
 * @param {unknown} data
 */
export const jsonLd = (data) => JSON.stringify(data).replace(/</g, "\\u003c");
