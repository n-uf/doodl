/**
 * Structured data (JSON-LD) builders for the site's pages. Server-safe, no React. The FAQ text comes from the same
 * parsed copy as the visible FAQ, so the markup repeats the page word for word (backticks removed).
 */
import { SITE_URL } from "@/app/site";
import type { PageContent } from "@/lib/content";
import { SITE_PAGES } from "@/lib/site-types";

const ORG_ID = "https://n-uf.com/#org";

/** The canonical URL of a route: the home keeps its trailing slash, inner pages have none. */
export function canonicalUrl(route: string): string {
  return route === "/" ? `${SITE_URL}/` : `${SITE_URL}${route}`;
}

/** JSON for a `<script type="application/ld+json">` body, with `<` escaped so the data can never close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * FAQ text for JSON-LD with `&`, `<` and `>` written as entities. Google reads an Answer's text as HTML, so a component name
 * such as `<DoodlCanvas />` left raw would be taken for a tag and dropped ("mount , and call exportJSON()"); escaped, it
 * stays the words the page shows.
 */
export function faqText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function faqJsonLd(page: PageContent) {
  if (page.faq.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: page.faq.map((f) => ({
      "@type": "Question",
      name: faqText(f.question),
      acceptedAnswer: { "@type": "Answer", text: faqText(f.answerText) },
    })),
  };
}

/** Home › Documentation › page (the compare page: Home › page; the docs hub: Home › Documentation). */
function breadcrumbJsonLd(route: string) {
  const label = SITE_PAGES.find((p) => p.href === route)?.label ?? route;
  const crumbs: { name: string; url: string }[] = [{ name: "Home", url: canonicalUrl("/") }];
  if (route.startsWith("/docs")) crumbs.push({ name: "Documentation", url: canonicalUrl("/docs") });
  if (route.startsWith("/blog")) crumbs.push({ name: "Blog", url: canonicalUrl("/blog") });
  if (route !== "/docs" && route !== "/blog") crumbs.push({ name: label, url: canonicalUrl(route) });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
  };
}

/** The day a blog article went live (set when its page merges); `dateModified` is the copy's own `updated`. */
const BLOG_PUBLISHED: Readonly<Record<string, string>> = {
  "/blog/annotate-a-web-page-with-javascript": "2026-12-05",
  "/blog/how-to-annotate-a-website": "2026-12-19",
};

function techArticleJsonLd(page: PageContent, route: string) {
  const published = BLOG_PUBLISHED[route];
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: page.h1,
    description: page.description,
    ...(published ? { datePublished: published } : {}),
    dateModified: page.updated,
    author: { "@id": ORG_ID },
    publisher: { "@id": ORG_ID },
    mainEntityOfPage: canonicalUrl(route),
  };
}

/** The JSON-LD objects of an inner page, in order. */
export function innerPageJsonLd(page: PageContent, route: string): object[] {
  if (route === "/blog") {
    return [
      breadcrumbJsonLd(route),
      { "@context": "https://schema.org", "@type": "CollectionPage", name: page.h1, description: page.description, url: canonicalUrl(route), publisher: { "@id": ORG_ID } },
    ];
  }
  const faq = faqJsonLd(page);
  return [breadcrumbJsonLd(route), techArticleJsonLd(page, route), ...(faq ? [faq] : [])];
}
