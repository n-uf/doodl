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

/** Bump when `npm run og` regenerates the per-page images, so social caches refetch them. */
const PAGE_IMAGE_VERSION = 2;

/** Share image of a page: the home keeps the studio capture, an inner page has public/og/<last route segment>.png (scripts/og-images.mjs). */
function shareImage(page: PageContent, route: string): typeof SHARE_IMAGE {
  if (route === "/") return SHARE_IMAGE;
  const parts = route.split("/").filter(Boolean);
  const slug = parts[0] === "blog" ? parts.join("-") : parts.pop(); // blog pages: blog.png, blog-<article>.png
  return { url: `/og/${slug}.png?v=${PAGE_IMAGE_VERSION}`, width: 1200, height: 630, alt: `${page.h1} · doodl` };
}

export function pageMetadata(page: PageContent, route: string): Metadata {
  const home = route === "/";
  const image = shareImage(page, route);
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
      images: [image],
    },
    twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [{ url: image.url, alt: image.alt }] },
  };
}
