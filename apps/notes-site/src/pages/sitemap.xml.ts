// The four indexable pages. No `lastmod`: a build time is not a change date.
import type { APIRoute } from "astro";
import { DEMO, HOME, INSTALL, LIVE, urlOf } from "../data/pages";

export const GET: APIRoute = () => {
  const urls = [HOME, INSTALL, LIVE, DEMO].map((page) => `  <url><loc>${urlOf(page.path)}</loc></url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
