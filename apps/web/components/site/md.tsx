import Link from "next/link";
import type { ReactNode } from "react";
import type { Token, Tokens } from "marked";
import { decodeEntities, inlineText, slugify } from "@/lib/content";
import { CodeBlock } from "./code-block";

/**
 * Renders marked tokens (from lib/content.ts) to React elements. Server component; no dangerouslySetInnerHTML:
 * every string goes through React's escaping. Class names are `ds-*`.
 */

function isInternal(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//");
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
        return <code key={i}>{decodeEntities((t as Tokens.Codespan).text)}</code>;
      case "br":
        return <br key={i} />;
      case "link": {
        const l = t as Tokens.Link;
        const inner = <MdInline tokens={l.tokens} />;
        return isInternal(l.href) ? (
          <Link key={i} href={l.href}>{inner}</Link>
        ) : (
          <a key={i} href={l.href} target="_blank" rel="noopener">{inner}</a>
        );
      }
      case "text":
      case "escape": {
        const x = t as Tokens.Text;
        return x.tokens ? <MdInline key={i} tokens={x.tokens} /> : decodeEntities(x.text);
      }
      default:
        // html, images and the like do not occur in the copy; show their text, never raw markup
        return decodeEntities((t as { text?: string }).text ?? t.raw);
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

function MdTable({ table }: { table: Tokens.Table }) {
  return (
    <div className="ds-table">
      <table>
        <thead>
          <tr>
            {table.header.map((c, i) => (
              <th key={i} scope="col" style={c.align ? { textAlign: c.align } : undefined}>
                <MdInline tokens={c.tokens} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((c, i) => (
                <td key={i} style={c.align ? { textAlign: c.align } : undefined}>
                  <MdInline tokens={c.tokens} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Block tokens. Tight list items hold `text` tokens, which render inline (no wrapping paragraph). */
export function Md({ tokens }: { tokens: Token[] | undefined }): ReactNode {
  if (!tokens) return null;
  return tokens.map((t, i) => {
    switch (t.type) {
      case "space":
        return null;
      case "heading": {
        const h = t as Tokens.Heading;
        const inner = <MdInline tokens={h.tokens} />;
        if (h.depth === 1) return <h1 key={i}>{inner}</h1>;
        if (h.depth === 2) return <h2 key={i} id={slugify(inlineText(h.tokens))}>{inner}</h2>;
        if (h.depth === 3) return <h3 key={i}>{inner}</h3>;
        return <h4 key={i}>{inner}</h4>;
      }
      case "paragraph":
        return <p key={i}><MdInline tokens={(t as Tokens.Paragraph).tokens} /></p>;
      case "text": {
        const x = t as Tokens.Text;
        return x.tokens ? <MdInline key={i} tokens={x.tokens} /> : decodeEntities(x.text);
      }
      case "list":
        return <MdList key={i} list={t as Tokens.List} />;
      case "table":
        return <MdTable key={i} table={t as Tokens.Table} />;
      case "blockquote":
        return <blockquote key={i}><Md tokens={(t as Tokens.Blockquote).tokens} /></blockquote>;
      case "hr":
        return <hr key={i} />;
      case "code": {
        const c = t as Tokens.Code;
        const lang = (c.lang ?? "").trim().split(/\s+/)[0] || undefined;
        return (
          <CodeBlock key={i} lang={lang} code={c.text}>
            <pre className="ds-code-pre">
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
