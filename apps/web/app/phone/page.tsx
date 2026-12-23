import type { Metadata } from "next";
import React from "react";
import { HomeStudio } from "@/components/site/home-studio";
import { PHONE_VIEW_PATH } from "@/components/studio/phone-view";
import { PHONE_VIEW_COPY } from "@/components/studio/phone-view-copy";
import { canonicalUrl } from "@/lib/jsonld";
import { OPEN_GRAPH, SHARE_IMAGE } from "../site";

const { pageTitle: title, pageDescription: description } = PHONE_VIEW_COPY;

// Its own title, description and og:url; the canonical is the home's, written by the page itself as the home does
// (Next strips the root canonical's trailing slash). Not in the sitemap, and no structured data: it is the home page.
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: null },
  openGraph: { ...OPEN_GRAPH, url: canonicalUrl(PHONE_VIEW_PATH), title, description },
  twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE.url] },
};

/** `/phone`: the home page with the phone view on in a wide window (components/studio/use-phone-view.ts). */
export default function PhonePage(): React.ReactElement {
  return (
    <>
      <link rel="canonical" href={canonicalUrl("/")} />
      <HomeStudio />
    </>
  );
}
