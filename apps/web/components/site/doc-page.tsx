import { loadPage } from "@/lib/content";
import { innerPageJsonLd } from "@/lib/jsonld";
import { JsonLd } from "./json-ld";
import { PageBody } from "./page-body";

/** A docs or compare page: the parsed copy, its body and its structured data (breadcrumbs, TechArticle, FAQPage). */
export function DocPage({ file, route }: { file: string; route: string }) {
  const page = loadPage(file);
  // the route a page file serves must be the one its copy names (`- url:`), or the metadata and structured data would disagree
  if (page.url !== route) throw new Error(`content/doodl/${file}: copy says url "${page.url}", but the page serves "${route}"`);
  return (
    <>
      <JsonLd data={innerPageJsonLd(page, route)} />
      <PageBody page={page} variant="docs" />
    </>
  );
}
