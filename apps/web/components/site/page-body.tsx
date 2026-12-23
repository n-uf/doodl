import type { PageContent, PageSection } from "@/lib/content";
import { DEMOS, type TocItem } from "@/lib/site-types";
import type { Tokens } from "marked";
import { Fragment } from "react";
import { Article } from "./article";
import { LazyDemo } from "./lazy-demo";
import { Md, MdCta, MdInline, MdRelated } from "./md";
import { SiteNotice } from "./site-notice";

/** The FAQ block with its h2: each question an h3 and each answer a paragraph, all visible server HTML. */
function Faq({ page }: { page: PageContent }) {
  if (page.faq.length === 0) return null;
  return (
    <section className="ds-faq" aria-labelledby="faq">
      <h2 id="faq">FAQ</h2>
      {page.faq.map((item, i) => (
        <div className="ds-faq-item" key={i}>
          <h3 className="ds-faq-q">
            <MdInline tokens={item.questionTokens} />
          </h3>
          <p className="ds-faq-a">
            <MdInline tokens={item.answerTokens} />
          </p>
        </div>
      ))}
    </section>
  );
}

/** The pages whose lists are lists of articles: shown as cards. */
const CARD_PAGES: readonly string[] = ["/blog"];

function Sections({ sections, notice = false, cards = false }: { sections: PageSection[]; notice?: boolean; cards?: boolean }) {
  return sections.map((s) => (
    <Fragment key={s.id}>
      {/* the stability notice belongs with the install steps: it sits right above them */}
      {notice && s.id === "install" ? <SiteNotice /> : null}
      <section className="ds-section" aria-labelledby={s.id}>
        <Md tokens={s.tokens} cards={cards} />
      </section>
    </Fragment>
  ));
}

/**
 * A page of the site from its parsed copy, laid out through Article's slots. Every word comes from the copy:
 * intro, takeaways, demo (from DEMOS), sections, FAQ, CTA, sections after the CTA (the compare page's Sources) and
 * Related. The "doc" variant is the home page inside the studio's card (with a Contents row, and the stability notice
 * above the Install section).
 */
export function PageBody({ page, variant }: { page: PageContent; variant: "docs" | "doc" }) {
  const demo = DEMOS[page.url];
  const toc: TocItem[] = [...page.sections, ...page.trailing].map((s) => ({ id: s.id, title: s.title }));
  if (page.faq.length > 0) toc.splice(page.sections.length, 0, { id: "faq", title: "FAQ" });

  return (
    <Article
      variant={variant}
      h1={page.h1}
      updated={page.updated}
      intro={<Md tokens={page.intro} />}
      takeaways={page.takeaways ? <Md tokens={[page.takeaways]} /> : undefined}
      demo={demo ?<LazyDemo kind={demo} /> : undefined}
      toc={toc}
      faq={<Faq page={page} />}
      cta={page.cta.length > 0 ? <MdCta tokens={page.cta} /> : undefined}
      related={
        page.related || page.trailing.length > 0 ? (
          <>
            <Sections sections={page.trailing} />
            {page.related ? (
              <>
                <h2 id="related">Related</h2>
                <MdRelated list={page.related as Tokens.List} />
              </>
            ) : null}
          </>
        ) : undefined
      }
    >
      <Sections sections={page.sections} notice={variant === "doc"} cards={CARD_PAGES.includes(page.url)} />
    </Article>
  );
}
