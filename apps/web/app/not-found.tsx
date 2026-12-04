import type { Metadata } from "next";
import { Sheet } from "@/components/site/article";
import { Md } from "@/components/site/md";
import { SiteShell } from "@/components/site/site-shell";
import { loadPage } from "@/lib/content";

const page = loadPage("404.md");

// No canonical (the home's would tell search engines this address is the home) and no sitemap entry. Next adds the
// noindex robots tag to every not-found page itself, so none is set here (a second one would double it).
export const metadata: Metadata = {
  title: { absolute: page.title },
  description: page.description,
  alternates: { canonical: null },
};

export default function NotFound() {
  return (
    <SiteShell>
      <Sheet>
        <Md tokens={page.lead} />
      </Sheet>
    </SiteShell>
  );
}
