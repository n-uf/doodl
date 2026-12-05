import type { MetadataRoute } from "next";
import { SITE_URL } from "./site";

// The private pages (gallery, settings, button demo) are kept out of search by their noindex tag, not here: a crawler
// must be allowed to fetch a page to read it.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
