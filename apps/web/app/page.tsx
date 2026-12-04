import type { Metadata } from "next";
import React from "react";
import { JsonLd } from "@/components/site/json-ld";
import { PageBody } from "@/components/site/page-body";
import { Studio } from "@/components/studio";
import { loadPage } from "@/lib/content";
import { canonicalUrl, faqJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/page-metadata";

const page = loadPage("home.md");

// Next's metadata API strips the root canonical's trailing slash, but the sitemap lists "https://doodl.n-uf.com/".
// So pageMetadata turns the canonical and og:url off for the home and the page renders both tags below
// (React hoists them into <head>).
export const metadata: Metadata = pageMetadata(page, "/");

/**
 * Home: the studio (a client component, one screen tall) and, below it, the home body from content/doodl/home.md
 * as server HTML: the page's one <h1>, so search engines see what doodl is without running JavaScript. The body
 * (PageBody variant "home") sits in `#about`, which the studio sidebar's "About doodl" link scrolls to; it carries
 * the stability notice. The root layout already holds the WebSite, SoftwareSourceCode and Organization data.
 */
export default function HomePage(): React.ReactElement {
  const faq = faqJsonLd(page);
  return (
    <>
      <link rel="canonical" href={canonicalUrl("/")} />
      <meta property="og:url" content={canonicalUrl("/")} />
      {faq ? <JsonLd data={[faq]} /> : null}
      <Studio />
      <main id="main" tabIndex={-1}>
        <PageBody page={page} variant="home" />
      </main>
    </>
  );
}
