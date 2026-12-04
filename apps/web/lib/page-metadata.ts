/**
 * Next metadata for a page of the site, from its parsed copy. The title is `absolute` so no title template adds a
 * suffix; the canonical is the page's own (inner pages without a trailing slash).
 *
 * The home is the exception: Next strips the trailing slash from a root canonical and og:url, but the sitemap lists
 * "https://doodl.n-uf.com/", so the home turns both off here and writes the two tags itself (see app/page.tsx).
 */
import type { Metadata } from "next";
import { OPEN_GRAPH, SHARE_IMAGE } from "@/app/site";
import type { PageContent } from "@/lib/content";
import { canonicalUrl } from "@/lib/jsonld";

export function pageMetadata(page: PageContent, route: string): Metadata {
  const home = route === "/";
  return {
    title: { absolute: page.title },
    description: page.description,
    alternates: { canonical: home ? null : canonicalUrl(route) },
    openGraph: {
      type: home ? "website" : "article",
      siteName: OPEN_GRAPH.siteName,
      locale: OPEN_GRAPH.locale,
      ...(home ? {} : { url: canonicalUrl(route) }),
      title: page.title,
      description: page.description,
      images: [SHARE_IMAGE],
    },
    twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [SHARE_IMAGE.url] },
  };
}
