import type { Metadata } from "next";
import { DocPage } from "@/components/site/doc-page";
import { loadPage } from "@/lib/content";
import { pageMetadata } from "@/lib/page-metadata";

const FILE = "docs-upgrade-from-26.md";
const ROUTE = "/docs/upgrade-from-26";

export const metadata: Metadata = pageMetadata(loadPage(FILE), ROUTE);

export default function Page() {
  return <DocPage file={FILE} route={ROUTE} />;
}
