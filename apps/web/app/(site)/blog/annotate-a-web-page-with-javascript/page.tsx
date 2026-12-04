import type { Metadata } from "next";
import { DocPage } from "@/components/site/doc-page";
import { loadPage } from "@/lib/content";
import { pageMetadata } from "@/lib/page-metadata";

const FILE = "blog-annotate-a-web-page-with-javascript.md";
const ROUTE = "/blog/annotate-a-web-page-with-javascript";

export const metadata: Metadata = pageMetadata(loadPage(FILE), ROUTE);

export default function Page() {
  return <DocPage file={FILE} route={ROUTE} />;
}
