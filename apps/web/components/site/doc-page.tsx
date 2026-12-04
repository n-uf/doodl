import { loadPage } from "@/lib/content";
import { innerPageJsonLd } from "@/lib/jsonld";
import { JsonLd } from "./json-ld";
import { PageBody } from "./page-body";

/** A docs or compare page: the parsed copy, its body and its structured data (breadcrumbs, TechArticle, FAQPage). */
export function DocPage({ file, route }: { file: string; route: string }) {
  const page = loadPage(file);
  return (
    <>
      <JsonLd data={innerPageJsonLd(page, route)} />
      <PageBody page={page} variant="docs" />
    </>
  );
}
