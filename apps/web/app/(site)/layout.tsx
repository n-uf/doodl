import type { ReactNode } from "react";
import { SiteJsonLd } from "@/components/site/site-json-ld";
import { SiteShell } from "@/components/site/site-shell";
import "@/components/studio/studio.css";
import "@/components/site/site.css";

/** The docs and comparison pages: the Space window with the left navigation (URLs unchanged, the group has no segment). */
export default function SiteLayout({ children }: { children: ReactNode }): React.ReactElement {
  return (
    <>
      <SiteJsonLd />
      <SiteShell>{children}</SiteShell>
    </>
  );
}
