import type { Viewport } from "next";
import React from "react";
import { PageBody } from "@/components/site/page-body";
import { Studio } from "@/components/studio";
import { loadPage } from "@/lib/content";

export const HOME_PAGE = loadPage("home.md");

/** The studio's sky goes under a phone's notch and home bar; studio.css keeps the controls clear of them (`env()`). */
export const HOME_VIEWPORT: Viewport = { viewportFit: "cover" };

/**
 * The home's body, used by `/` and by `/phone` (the same page with the phone view on): the studio (a client component,
 * one screen tall) whose document is the whole home copy (content/doodl/home.md), rendered here as server HTML
 * (PageBody variant "doc") and handed to the studio as a prop.
 */
export function HomeStudio(): React.ReactElement {
  return (
    <main id="main" tabIndex={-1}>
      {/* the whole home page is the studio's document: server HTML inside the card, markable in place */}
      <Studio siteDoc={<PageBody page={HOME_PAGE} variant="doc" />} />
    </main>
  );
}
