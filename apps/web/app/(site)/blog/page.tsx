import type { Metadata } from "next";
import { DocPage } from "@/components/site/doc-page";
import { loadPage } from "@/lib/content";
import { pageMetadata } from "@/lib/page-metadata";

const FILE = "blog.md";
const ROUTE = "/blog";

export const metadata: Metadata = pageMetadata(loadPage(FILE), ROUTE);

export default function Page() {
  return <DocPage file={FILE} route={ROUTE} />;
}
