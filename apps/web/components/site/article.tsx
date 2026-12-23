import type { ReactNode } from "react";
import type { TocItem } from "@/lib/site-types";
import "@/components/studio/studio.css";
import "./site.css";

export interface ArticleProps {
  /**
   * "docs": inside SiteShell, with the On-this-page column.
   * "doc": the home page inside the studio's card, with a Contents row instead of the side column.
   */
  variant: "docs" | "doc";
  /** the page's one and only h1 */
  h1: string;
  /** ISO yyyy-mm-dd; shown as "Updated 4 December 2026" */
  updated: string;
  intro: ReactNode;
  /** a `<ul>`; wrapped here in the "Key takeaways" box. Left out when the page has none: no box then */
  takeaways?: ReactNode;
  /** a live demo; it reserves its own height (LazyDemo), so nothing shifts when it loads */
  demo?: ReactNode;
  toc: TocItem[];
  /** the h2 sections */
  children: ReactNode;
  faq?: ReactNode;
  cta?: ReactNode;
  related?: ReactNode;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-04" to "4 December 2026" (no Intl: the same text on the server and in every browser). */
function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function TocList({ toc }: { toc: TocItem[] }): React.ReactElement {
  return (
    <ol>
      {toc.map((t) => (
        <li key={t.id}>
          <a href={`#${t.id}`}>{t.title}</a>
        </li>
      ))}
    </ol>
  );
}

function ArticleBody(p: ArticleProps): React.ReactElement {
  // a contents list of one entry points at the only section there is: it is left out
  const hasToc = p.variant === "docs" && p.toc.length > 1;
  return (
    <div className="ds-sheet" data-variant={p.variant}>
      <article className="ds-art">
        <header className="ds-head">
          <h1 className="ds-h1" id="ds-h1">
            {p.h1}
          </h1>
          <p className="ds-updated">
            <time dateTime={p.updated}>Updated {formatDate(p.updated)}</time>
          </p>
        </header>
        <div className="ds-intro">{p.intro}</div>
        {p.demo ? <div className="ds-demo-slot">{p.demo}</div> : null}
        {p.takeaways ? (
          <aside className="ds-takeaways" aria-labelledby="ds-takeaways-h">
            <h2 id="ds-takeaways-h">Key takeaways</h2>
            {p.takeaways}
          </aside>
        ) : null}
        {p.variant === "doc" && p.toc.length > 1 ? (
          <nav className="ds-contents" aria-label="Contents">
            <span className="ds-contents-h">Contents</span>
            <TocList toc={p.toc} />
          </nav>
        ) : null}
        {hasToc ? (
          <details className="ds-toc-inline">
            <summary>On this page</summary>
            <TocList toc={p.toc} />
          </details>
        ) : null}
        <div className="ds-sections">{p.children}</div>
        {p.faq}
        {p.cta ? <section className="ds-cta">{p.cta}</section> : null}
        {p.related ? <section className="ds-related">{p.related}</section> : null}
        {hasToc ? (
          <nav className="ds-toc-side" aria-label="On this page">
            <p className="ds-toc-h">On this page</p>
            <TocList toc={p.toc} />
          </nav>
        ) : null}
      </article>
    </div>
  );
}

/** A plain sheet for pages that are not articles (a not-found page, say): the same surface and type, any children. */
export function Sheet({ children }: { children: ReactNode }): React.ReactElement {
  return (
    <div className="ds-sheet">
      <div className="ds-art ds-plain">{children}</div>
    </div>
  );
}

/**
 * A docs page body, or the home page inside the studio's card ("doc"). Order: h1, updated, intro, demo, takeaways,
 * contents, sections, FAQ, call to action, related pages.
 */
export function Article(props: ArticleProps): React.ReactElement {
  if (props.variant === "doc") {
    // The studio's document: the card supplies the window, the theme and the gradient. `.ds` only scopes the site's own selectors.
    return (
      <div className="ds sdoc">
        <ArticleBody {...props} />
      </div>
    );
  }
  return <ArticleBody {...props} />;
}
