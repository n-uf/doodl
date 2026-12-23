import type { Metadata } from "next";
import React from "react";
import { HOME_PAGE as page, HOME_VIEWPORT, HomeStudio } from "@/components/site/home-studio";
import { JsonLd } from "@/components/site/json-ld";
import { SiteJsonLd } from "@/components/site/site-json-ld";
import { canonicalUrl, faqJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/page-metadata";

// Next's metadata API strips the root canonical's trailing slash, but the sitemap lists "https://doodl.n-uf.com/".
// So pageMetadata turns the canonical and og:url off for the home and the page renders both tags below
// (React hoists them into <head>).
export const metadata: Metadata = pageMetadata(page, "/");
export const viewport = HOME_VIEWPORT;

/**
 * Home: HomeStudio, the studio whose document is the whole home copy as server HTML. It holds the page's one <h1>,
 * every section, the FAQ and the stability notice, so search engines and readers see what doodl is without running
 * JavaScript; once the studio loads, the same text is markable in place. SiteJsonLd adds the WebSite,
 * SoftwareSourceCode and Organization data.
 */
export default function HomePage(): React.ReactElement {
  const faq = faqJsonLd(page);
  return (
    <>
      <link rel="canonical" href={canonicalUrl("/")} />
      <meta property="og:url" content={canonicalUrl("/")} />
      <SiteJsonLd />
      {faq ? <JsonLd data={[faq]} /> : null}
      <HomeStudio />
    </>
  );
}
