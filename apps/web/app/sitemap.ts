import type { MetadataRoute } from "next";
import { loadPage } from "@/lib/content";
import { canonicalUrl } from "@/lib/jsonld";
import { SITE_PAGES } from "@/lib/site-types";

/**
 * The pages that exist and answer 200: home, docs hub, four guides, comparison, the blog index and its two articles.
 * `lastModified` is each page's own
 * `updated` date from its copy file, never the build date. The gallery, settings and button demo are private
 * (noindex tags on the pages) and the two reserved paths in site-types.ts are not built.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return SITE_PAGES.map((p) => ({ url: canonicalUrl(p.href), lastModified: loadPage(p.file).updated }));
}
