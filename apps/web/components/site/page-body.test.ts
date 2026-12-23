import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadPage } from "@/lib/content";
import { SITE_PAGES } from "@/lib/site-types";
import { PageBody } from "./page-body";

vi.mock("./lazy-demo", () => ({ LazyDemo: () => null })); // the demos load in the browser only

/** The page's body as the server sends it: what a reader without JavaScript, or a search engine, gets. */
const html = (file: string): string => renderToStaticMarkup(createElement(PageBody, { page: loadPage(file), variant: file === "home.md" ? "doc" : "docs" }));

describe("the pages' server HTML", () => {
  it("the blog index: each article is an h3 whose only content is its link", () => {
    const blog = html("blog.md");
    const heads = [...blog.matchAll(/<h([1-6])[^>]*>(.*?)<\/h\1>/g)].map((m) => `h${m[1]} ${m[2]}`);
    expect(heads).toEqual([
      "h1 doodl blog: drawing and annotation on the web",
      "h2 Articles",
      'h3 <a class="ds-card-link" href="/blog/annotate-a-web-page-with-javascript">Annotate a web page with JavaScript</a>',
      'h3 <a class="ds-card-link" href="/blog/how-to-annotate-a-website">How to annotate a website</a>',
      "h2 Related",
    ]);
  });

  it("every page but the blog index shows its takeaways", () => {
    const without = SITE_PAGES.filter((p) => !/<aside class="ds-takeaways"[^>]*><h2[^>]*>Key takeaways<\/h2><ul><li>/.test(html(p.file)));
    expect(without.map((p) => p.href)).toEqual(["/blog"]);
  });

  // the script takes the stop away from a table that fits; without a script a wide one must still scroll by keyboard
  it("a table is a named keyboard stop", () => {
    expect(html("compare-react-pdf-annotation-libraries.md")).toContain(
      '<div class="ds-fade ds-table" role="region" aria-label="The comparison: table, scrolls sideways" tabindex="0">',
    );
  });

  it("the comparison's JavaScript section keeps its address", () => {
    const compare = html("compare-react-pdf-annotation-libraries.md");
    expect(compare).toContain('<h2 id="javascript-annotation-library">JavaScript annotation library</h2>');
    expect(compare).toContain('<a href="#javascript-annotation-library">JavaScript annotation library</a>');
  });
});
