import type { Metadata } from "next";
import { PHONE_VIEW_PATH } from "@/components/studio/phone-view";
import { PHONE_VIEW_COPY } from "@/components/studio/phone-view-copy";
import { canonicalUrl } from "@/lib/jsonld";
import { OPEN_GRAPH, SHARE_IMAGE } from "../site";

const { pageTitle: title, pageDescription: description } = PHONE_VIEW_COPY;

// The home page once more, with the phone view on: kept out of search like the settings, by its noindex tag. No
// canonical (a noindex page must not point at the home), not in the sitemap, no structured data. robots.txt must not
// block it, or the noindex tag can't be read (see app/robots.ts).
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  openGraph: { ...OPEN_GRAPH, url: canonicalUrl(PHONE_VIEW_PATH), title, description },
  twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE.url] },
};

export default function Layout({ children }: { children: React.ReactNode }): React.ReactNode {
  return children;
}
