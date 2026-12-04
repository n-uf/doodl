import type { Metadata } from "next";
import React from "react";
import { JsonLd } from "@/components/site/json-ld";
import { SiteJsonLd } from "@/components/site/site-json-ld";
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
 * Home: the studio (a client component, one screen tall) whose document is the whole home copy
 * (content/doodl/home.md), rendered here as server HTML (PageBody variant "doc") and handed to the studio as a prop. It
 * holds the page's one <h1>, every section, the FAQ and the stability notice, so search engines and readers see what
 * doodl is without running JavaScript; once the studio loads, the same text is markable in place. SiteJsonLd adds the
 * WebSite, SoftwareSourceCode and Organization data.
 */
export default function HomePage(): React.ReactElement {
  const faq = faqJsonLd(page);
  return (
    <>
      <link rel="canonical" href={canonicalUrl("/")} />
      <meta property="og:url" content={canonicalUrl("/")} />
      <SiteJsonLd />
      {faq ? <JsonLd data={[faq]} /> : null}
      <main id="main" tabIndex={-1}>
        {/* the whole home page is the studio's document: server HTML inside the card, markable in place */}
        <Studio siteDoc={<PageBody page={page} variant="doc" />} />
      </main>
    </>
  );
}
