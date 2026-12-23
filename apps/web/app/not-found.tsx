import type { Tokens } from "marked";
import type { Metadata } from "next";
import { Sheet } from "@/components/site/article";
import { Md, MdActions } from "@/components/site/md";
import { SiteShell } from "@/components/site/site-shell";
import { loadPage } from "@/lib/content";
import { OPEN_GRAPH, SHARE_IMAGE } from "./site";

const page = loadPage("404.md");

// No canonical (the home's would tell search engines this address is the home) and no sitemap entry. Next adds the
// noindex robots tag to every not-found page itself, so none is set here (a second one would double it).
export const metadata: Metadata = {
  title: { absolute: page.title },
  description: page.description,
  alternates: { canonical: null },
  // its own share tags (the site default would show the home's title); no og:url: this address is not a page
  openGraph: { ...OPEN_GRAPH, title: page.title, description: page.description },
  twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [{ url: SHARE_IMAGE.url, alt: SHARE_IMAGE.alt }] },
};

export default function NotFound() {
  return (
    <SiteShell>
      <Sheet>
        {/* the copy's heading and sentence, then its list of links as buttons */}
        <Md tokens={page.lead.filter((t) => t.type !== "list")} />
        {page.lead.map((t, i) => (t.type === "list" ? <MdActions key={i} list={t as Tokens.List} /> : null))}
      </Sheet>
    </SiteShell>
  );
}
