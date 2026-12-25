import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import type { Token, Tokens } from "marked";
import { codeParts, codeWrap } from "@/lib/code-breaks";
import { inlineText, linkItem, slugify } from "@/lib/content";
import { CodeBlock } from "./code-block";
import { ScrollFade } from "./scroll-fade";

/**
 * Renders marked tokens (from lib/content.ts) to React elements. Server component; no dangerouslySetInnerHTML:
 * every string goes through React's escaping (marked leaves text and codespan tokens raw, so nothing is decoded).
 * Class names are `ds-*`. The block types handled here are the ones lib/content.ts lets through (RENDERED_BLOCKS).
 */

function isInternal(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//");
}

/** A link by its target: site paths through next/link; in-page `#anchor` and `mailto:` plain; `https:`/`http:` open a new tab; anything else (javascript:, data:...) is text, not a link. */
function MdLink({ href, className, children }: { href: string; className?: string; children: ReactNode }): ReactNode {
  if (isInternal(href)) return <Link href={href} className={className}>{children}</Link>;
  if (href.startsWith("#") || /^mailto:/i.test(href)) return <a href={href} className={className}>{children}</a>;
  if (/^https?:\/\//i.test(href)) {
    return (
      <a href={href} className={className} target="_blank" rel="noopener">
        {children}
      </a>
    );
  }
  return children;
}

const WRAP_CLASS = { never: "ds-nb", phone: "ds-nb-wide", free: undefined } as const;

/** The class of one part of a cut name. A long scope ("@nutrient-sdk/") or call ("serializeState(") is marked: a table's first column on the smallest phones is narrower than it. */
function partClass(part: string, index: number, short: boolean): string | undefined {
  const wrap = short ? undefined : WRAP_CLASS[codeWrap(part)];
  const scope = index === 0 && /^@.{10}|^.{10,}\($/.test(part) ? "ds-scope-long" : undefined;
  return [wrap, scope].filter(Boolean).join(" ") || undefined;
}

/** Inline code: short names never break, long ones only after a slash or before a call inside a call (or, longer than a line, where they must). */
function InlineCode({ text }: { text: string }) {
  const whole = WRAP_CLASS[codeWrap(text)];
  const parts = codeParts(text);
  if (parts.length === 1) return <code className={whole}>{text}</code>;
  const short = whole === WRAP_CLASS.never;
  return (
    <code className={short ? whole : undefined}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 ? <wbr /> : null}
          <span className={partClass(part, i, short)}>{part}</span>
        </Fragment>
      ))}
    </code>
  );
}

/** Inline tokens: text, bold, italic, `code`, links, line breaks. */
export function MdInline({ tokens }: { tokens: Token[] | undefined }): ReactNode {
  if (!tokens) return null;
  return tokens.map((t, i) => {
    switch (t.type) {
      case "strong":
        return <strong key={i}><MdInline tokens={(t as Tokens.Strong).tokens} /></strong>;
      case "em":
        return <em key={i}><MdInline tokens={(t as Tokens.Em).tokens} /></em>;
      case "del":
        return <del key={i}><MdInline tokens={(t as Tokens.Del).tokens} /></del>;
      case "codespan":
        return <InlineCode key={i} text={(t as Tokens.Codespan).text} />;
      case "br":
        return <br key={i} />;
      case "link": {
        const l = t as Tokens.Link;
        return (
          <MdLink key={i} href={l.href}>
            <MdInline tokens={l.tokens} />
          </MdLink>
        );
      }
      case "text":
      case "escape": {
        const x = t as Tokens.Text;
        return x.tokens ? <MdInline key={i} tokens={x.tokens} /> : x.text;
      }
      default:
        // html, images and the like do not occur in the copy; show their text, never raw markup
        return (t as { text?: string }).text ?? t.raw;
    }
  });
}

function MdList({ list }: { list: Tokens.List }) {
  const items = list.items.map((item, i) => (
    <li key={i}>
      <Md tokens={item.tokens} />
    </li>
  ));
  return list.ordered ? <ol start={list.start === "" ? undefined : list.start}>{items}</ol> : <ul>{items}</ul>;
}

/** May the text's first letter become a capital? Not when it is code, nor the product's name, which is always lower case. */
function startsWithWord(tokens: Token[]): boolean {
  const first = tokens[0];
  return first?.type === "text" && !/^doodl\b/.test((first as Tokens.Text).text);
}

/**
 * A list of `[title](href): description` items as cards (the blog index). The title is an h3 (the list stands under an h2)
 * that holds the card's one link and nothing else; CSS stretches the link over the whole card. A list with an item of
 * another shape stays a plain list.
 */
function MdCards({ list }: { list: Tokens.List }) {
  const cards = list.items.map(linkItem);
  if (!cards.every((c) => c !== null)) return <MdList list={list} />;
  return (
    <ul className="ds-cards">
      {cards.map(({ link, description }, i) => (
        <li className="ds-card" key={i}>
          <div className="ds-card-t">
            <h3>
              <MdLink href={link.href} className="ds-card-link">
                <MdInline tokens={link.tokens} />
              </MdLink>
            </h3>
            <span className="ds-card-arrow" aria-hidden="true">
              →
            </span>
          </div>
          {description.length > 0 ? (
            <p className={startsWithWord(description) ? "ds-card-d ds-cap" : "ds-card-d"}>
              <MdInline tokens={description} />
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The Related list: rows of pills. Items that are a link stand in the first row; items with words before their link
 * ("Further reading: [title](href)") get a row of their own under those words.
 */
export function MdRelated({ list }: { list: Tokens.List }) {
  const rows = new Map<string, Token[]>([["", []]]);
  for (const item of list.items) {
    const inline = (item.tokens[0] as Tokens.Text | undefined)?.tokens ?? [];
    const at = inline.findIndex((t) => t.type === "link");
    if (item.tokens.length !== 1 || at < 0 || at !== inline.length - 1) return <MdList list={list} />;
    const label = inlineText(inline.slice(0, at)).replace(/:\s*$/, "").trim();
    rows.set(label, [...(rows.get(label) ?? []), inline[at]!]);
  }
  return [...rows].map(([label, links], r) =>
    links.length === 0 ? null : (
      <Fragment key={r}>
        {label ? (
          <p className="ds-related-h" id={`related-${slugify(label)}`}>
            {label}
          </p>
        ) : null}
        <ul aria-labelledby={label ? `related-${slugify(label)}` : "related"}>
          {links.map((link, i) => (
            <li key={i}>
              <MdInline tokens={[link]} />
            </li>
          ))}
        </ul>
      </Fragment>
    ),
  );
}

/** A list of links as buttons (the not-found page): the first is filled, the others are outlined. */
export function MdActions({ list }: { list: Tokens.List }) {
  const links = list.items.map(linkItem);
  if (!links.every((l) => l !== null)) return <MdList list={list} />;
  return (
    <ul className="ds-actions">
      {links.map(({ link }, i) => (
        <li key={i}>
          <MdLink href={link.href} className={i === 0 ? "ds-btn" : "ds-btn ds-btn-outline"}>
            <MdInline tokens={link.tokens} />
          </MdLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * A table that scrolls sideways where it is wider than the text, then as a keyboard-focusable, labelled region; the first
 * cell of each body row is its row header, and that column stays in view. Each header cell carries the length of its
 * column's longest text (`--n`): CSS gives a column room for its words up to a limit, and a short one only what it needs.
 */
function MdTable({ table, heading }: { table: Tokens.Table; heading: string }) {
  const longest = table.header.map((h, i) => Math.max(...[h, ...table.rows.map((r) => r[i])].map((c) => inlineText(c?.tokens).length)));
  return (
    <div className="ds-table-frame">
      <ScrollFade className="ds-table" label={heading ? `${heading}: table, scrolls sideways` : "Table, scrolls sideways"}>
        <table>
          <thead>
            <tr>
              {table.header.map((c, i) => (
                <th
                  key={i}
                  scope="col"
                  data-pinned={i === 0 ? "" : undefined}
                  style={{ "--n": longest[i], textAlign: c.align ?? undefined } as CSSProperties}
                  aria-label={inlineText(c.tokens).trim() ? undefined : "Row"}
                >
                  <MdInline tokens={c.tokens} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r}>
                {row.map((c, i) => {
                  const style = c.align ? { textAlign: c.align } : undefined;
                  return i === 0 ? (
                    <th key={i} scope="row" style={style}>
                      <MdInline tokens={c.tokens} />
                    </th>
                  ) : (
                    <td key={i} style={style}>
                      <MdInline tokens={c.tokens} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollFade>
    </div>
  );
}

/**
 * Splits inline tokens after their first sentence: the first period, in a plain text token, that is followed by
 * whitespace or the end of the token run. Periods inside `code`, links, bold and the like never end the lead, and
 * neither does one inside a word ("26.12.0"). Every character stays on one side: the period goes to the lead, the
 * whitespace after it to the rest. With no such period, the whole run is the lead.
 */
export function splitFirstSentence(tokens: Token[]): { lead: Token[]; rest: Token[] } {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.type !== "text" || (t as Tokens.Text).tokens) continue;
    const text = (t as Tokens.Text).text;
    const m = /\.(?=\s|$)/.exec(text);
    if (!m) continue;
    const cut = m.index + 1;
    const head = { ...t, raw: text.slice(0, cut), text: text.slice(0, cut) } as Token;
    const tail = { ...t, raw: text.slice(cut), text: text.slice(cut) } as Token;
    return { lead: [...tokens.slice(0, i), head], rest: text.slice(cut) ? [tail, ...tokens.slice(i + 1)] : tokens.slice(i + 1) };
  }
  return { lead: tokens, rest: [] };
}

/** The CTA block: the first sentence of its first paragraph is the lead (`ds-cta-lead`), everything else is the copy as written. */
export function MdCta({ tokens }: { tokens: Token[] }): ReactNode {
  const first = tokens[0];
  if (!first || first.type !== "paragraph") return <Md tokens={tokens} />;
  const { lead, rest } = splitFirstSentence((first as Tokens.Paragraph).tokens);
  return (
    <>
      <p>
        <span className="ds-cta-lead">
          <MdInline tokens={lead} />
        </span>
        <MdInline tokens={rest} />
      </p>
      <Md tokens={tokens.slice(1)} />
    </>
  );
}

/** Block tokens. Tight list items hold `text` tokens, which render inline (no wrapping paragraph). `cards`: lists of links become cards. */
export function Md({ tokens, cards = false }: { tokens: Token[] | undefined; cards?: boolean }): ReactNode {
  if (!tokens) return null;
  let heading = ""; // the text of the last heading before a table, for its label
  return tokens.map((t, i) => {
    switch (t.type) {
      case "space":
        return null;
      case "heading": {
        const h = t as Tokens.Heading;
        heading = inlineText(h.tokens);
        const inner = <MdInline tokens={h.tokens} />;
        if (h.depth === 1) return <h1 key={i} className="ds-h1">{inner}</h1>;
        if (h.depth === 2) return <h2 key={i} id={slugify(inlineText(h.tokens))}>{inner}</h2>;
        if (h.depth === 3) return <h3 key={i}>{inner}</h3>;
        return <h4 key={i}>{inner}</h4>;
      }
      case "paragraph":
        return <p key={i}><MdInline tokens={(t as Tokens.Paragraph).tokens} /></p>;
      case "text": {
        const x = t as Tokens.Text;
        return x.tokens ? <MdInline key={i} tokens={x.tokens} /> : x.text;
      }
      case "list":
        return cards ? <MdCards key={i} list={t as Tokens.List} /> : <MdList key={i} list={t as Tokens.List} />;
      case "table":
        return <MdTable key={i} table={t as Tokens.Table} heading={heading} />;
      case "blockquote":
        return <blockquote key={i}><Md tokens={(t as Tokens.Blockquote).tokens} /></blockquote>;
      case "hr":
        return <hr key={i} />;
      case "code": {
        const c = t as Tokens.Code;
        const lang = (c.lang ?? "").trim().split(/\s+/)[0] || undefined;
        return (
          <CodeBlock key={i} lang={lang} code={c.text}>
            <pre className="ds-code-pre" tabIndex={0}>
              <code className={lang ? `language-${lang}` : undefined}>{c.text}</code>
            </pre>
          </CodeBlock>
        );
      }
      default:
        return null;
    }
  });
}
