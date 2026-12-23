/**
 * Content pipeline of the doodl site: reads the reviewed copy (content/doodl/*.md, verbatim from the SEO hub) and
 * turns it into a PageContent that the page code walks. Server-only (reads files with node:fs at build time);
 * keep client imports out of this file.
 *
 * Copy format (see content/doodl/README in the SEO folder): metadata lines at the top (`- url:`, `- title: … [N]`,
 * `- description: … [N]`, `- h1:`, `- jsonld:`, `- main keyword:`), `> ` builder notes (never rendered), then
 * `## Intro`, `## Key takeaways`, any number of `## Section`s, `## FAQ` (`**Q: …**` + `A (N words): …`), `## CTA`,
 * `## Related` and a trailing `updated: YYYY-MM-DD`.
 */
import fs from "node:fs";
import path from "node:path";
import { Lexer, type Token, type Tokens } from "marked";

export interface FaqItem {
  /** question as plain text (no markup) */
  question: string;
  /** question inline tokens, for display */
  questionTokens: Token[];
  /** answer inline tokens, for display (keeps `code`, links, bold) */
  answerTokens: Token[];
  /** answer as plain text, backticks removed: what the FAQPage JSON-LD carries */
  answerText: string;
}

export interface PageSection {
  /** anchor id of the h2 (slug of its title) */
  id: string;
  /** the h2 text, plain */
  title: string;
  /** block tokens, starting with the h2 heading token itself */
  tokens: Token[];
}

export interface PageContent {
  /** route from the copy's `- url:` line ("/", "/docs", …); "" for the 404 */
  url: string;
  /** `<title>` from the copy, the `[N]` char count removed */
  title: string;
  /** meta description from the copy, the `[N]` char count removed */
  description: string;
  h1: string;
  /** ISO date from the trailing `updated:` line */
  updated: string;
  /** body before the first `## ` heading (only the 404 has any: its `# Page not found` text and links) */
  lead: Token[];
  intro: Token[];
  /** the list under "Key takeaways" */
  takeaways: Token | null;
  /** every other h2 section before the CTA, in order */
  sections: PageSection[];
  faq: FaqItem[];
  /** CTA block tokens (paragraph and code), without its heading */
  cta: Token[];
  /** sections that follow the CTA in the copy (the compare page's "Sources"), in order */
  trailing: PageSection[];
  /** the list under "Related" */
  related: Token | null;
}

const CONTENT_DIR = path.join(process.cwd(), "content", "doodl");
const cache = new Map<string, PageContent>();

/** Lowercase, ASCII, hyphen-separated id for an h2 title. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Plain text of inline tokens: markup and backticks dropped, words kept. (marked leaves text and codespan tokens raw, never entity-encoded.) */
export function inlineText(tokens: Token[] | undefined): string {
  if (!tokens) return "";
  let out = "";
  for (const t of tokens) {
    const sub = (t as { tokens?: Token[] }).tokens;
    if (sub && t.type !== "codespan") out += inlineText(sub);
    else if (t.type === "br") out += " ";
    else out += (t as { text?: string }).text ?? t.raw;
  }
  return out;
}

/**
 * A list item written as `[title](href): description`, taken apart for a card: the link and what follows it, without the
 * colon that joined the two in the sentence. Null when the item has another shape.
 */
export function linkItem(item: Tokens.ListItem): { link: Tokens.Link; description: Token[] } | null {
  const only = item.tokens.length === 1 ? item.tokens[0] : undefined;
  if (only?.type !== "text" && only?.type !== "paragraph") return null;
  const [link, next, ...more] = (only as Tokens.Text).tokens ?? [];
  if (link?.type !== "link") return null;
  if (!next) return { link: link as Tokens.Link, description: [] };
  const joined = next.type === "text" ? /^:\s+(.*)$/s.exec((next as Tokens.Text).text) : null;
  if (!joined) return null;
  // nothing after the colon in this token: the description begins with `code`, bold text or the like
  const first = joined[1] ? [{ ...next, raw: joined[1], text: joined[1] } as Token] : [];
  return { link: link as Tokens.Link, description: [...first, ...more] };
}

/** The block token types components/site/md.tsx renders; anything else in the copy would be dropped silently, so loadPage throws instead. */
const RENDERED_BLOCKS = new Set(["space", "heading", "paragraph", "text", "list", "table", "blockquote", "hr", "code"]);

function assertRendered(tokens: Token[], file: string): void {
  for (const t of tokens) {
    if (!RENDERED_BLOCKS.has(t.type)) {
      throw new Error(`content/doodl/${file}: "${t.type}" block is not rendered (raw HTML and other blocks are not supported): ${t.raw.trim().slice(0, 60)}`);
    }
    if (t.type === "list") for (const item of (t as Tokens.List).items) assertRendered(item.tokens, file);
    else if (t.type === "blockquote") assertRendered((t as Tokens.Blockquote).tokens, file);
  }
}

/** Block tokens of a piece of copy (blank-line tokens dropped); throws on a block the page code cannot render. */
function blockTokens(src: string, file: string): Token[] {
  const tokens = new Lexer().lex(src).filter((t) => t.type !== "space");
  assertRendered(tokens, file);
  return tokens;
}

/** Split lines into `## ` sections, skipping anything inside a fenced code block. */
function splitSections(lines: string[]): { lead: string[]; sections: { title: string; body: string[] }[] } {
  const lead: string[] = [];
  const sections: { title: string; body: string[] }[] = [];
  let fence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h2 = !fence && /^##\s+(.+?)\s*$/.exec(line);
    if (h2 && !/^###/.test(line)) sections.push({ title: h2[1]!, body: [] });
    else (sections.length ? sections[sections.length - 1]!.body : lead).push(line);
  }
  return { lead, sections };
}

function parseFaq(body: string[]): FaqItem[] {
  const items: { q: string; a: string[] }[] = [];
  for (const line of body) {
    const q = /^\*\*Q:\s*(.+?)\*\*\s*$/.exec(line);
    if (q) {
      items.push({ q: q[1]!, a: [] });
      continue;
    }
    const cur = items[items.length - 1];
    if (!cur) continue;
    const a = /^A \(\d+ words\):\s*(.*)$/.exec(line);
    if (a) cur.a.push(a[1]!);
    else if (line.trim() && cur.a.length) cur.a.push(line.trim());
  }
  return items.map(({ q, a }) => {
    const answer = a.join(" ");
    const questionTokens = Lexer.lexInline(q);
    const answerTokens = Lexer.lexInline(answer);
    return { question: inlineText(questionTokens), questionTokens, answerTokens, answerText: inlineText(answerTokens) };
  });
}

/** The one list a section is made of ("Key takeaways", "Related"); anything else in it would be dropped, so it throws. */
function listOnly(tokens: Token[], title: string, file: string): Token | null {
  const other = tokens.find((t, i) => t.type !== "list" || i > 0);
  if (other) throw new Error(`content/doodl/${file}: section "${title}" holds more than its list (${other.type}): ${other.raw.trim().slice(0, 60)}`);
  return tokens[0] ?? null;
}

function toSection(s: { title: string; body: string[] }, file: string): PageSection {
  const title = s.title.replace(/`/g, "");
  const heading = blockTokens(`## ${s.title}`, file)[0]!;
  return { id: slugify(title), title, tokens: [heading, ...blockTokens(s.body.join("\n"), file)] };
}

/** Parse one copy file. Cached per file for the life of the build. */
export function loadPage(file: string): PageContent {
  const hit = cache.get(file);
  if (hit) return hit;

  const raw = fs.readFileSync(path.join(CONTENT_DIR, file), "utf8");
  const all = raw.split(/\r?\n/);

  // Header: `# Page copy: …`, `- key: value` lines, `> ` notes and blanks, up to the first real body line.
  const meta: Record<string, string> = {};
  let i = 0;
  for (; i < all.length; i++) {
    const line = all[i]!;
    if (/^#\s+Page copy:/.test(line) || line.trim() === "" || line.startsWith("> ")) continue;
    const m = /^-\s+([a-z0-9 ]+):\s*(.*)$/i.exec(line);
    if (!m) break;
    meta[m[1]!.trim().toLowerCase()] = m[2]!.trim();
  }

  // Body: drop builder notes and the trailing `updated:` line (outside code fences).
  let updated = "";
  let fence = false;
  const body: string[] = [];
  for (const line of all.slice(i)) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (!fence) {
      if (line.startsWith("> ")) continue;
      const u = /^updated:\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(line);
      if (u) {
        updated = u[1]!;
        continue;
      }
    }
    body.push(line);
  }
  if (!updated) throw new Error(`content/doodl/${file}: no "updated: YYYY-MM-DD" line`);

  const stripCount = (s: string | undefined): string => (s ?? "").replace(/\s*\[\d+\]\s*$/, "").trim();
  const { lead, sections: raws } = splitSections(body);

  const page: PageContent = {
    url: (meta["url"] ?? "").replace(/`/g, "").startsWith("/") ? (meta["url"] ?? "").replace(/`/g, "") : "",
    title: stripCount(meta["title"]),
    description: stripCount(meta["description"]),
    h1: meta["h1"] ?? "",
    updated,
    lead: blockTokens(lead.join("\n"), file),
    intro: [],
    takeaways: null,
    sections: [],
    faq: [],
    cta: [],
    trailing: [],
    related: null,
  };

  let seenCta = false;
  for (const s of raws) {
    const key = s.title.trim().toLowerCase();
    if (key === "intro") page.intro = blockTokens(s.body.join("\n"), file);
    else if (key === "key takeaways") page.takeaways = listOnly(blockTokens(s.body.join("\n"), file), s.title, file);
    else if (key === "faq") page.faq = parseFaq(s.body);
    else if (key === "cta") {
      page.cta = blockTokens(s.body.join("\n"), file);
      seenCta = true;
    } else if (key === "related") page.related = listOnly(blockTokens(s.body.join("\n"), file), s.title, file);
    else (seenCta ? page.trailing : page.sections).push(toSection(s, file));
  }

  const ids = [...page.sections, ...page.trailing].map((s) => s.id);
  const dup = ids.find((id, n) => ids.indexOf(id) !== n);
  if (dup) throw new Error(`content/doodl/${file}: duplicate section id "${dup}"`);
  if (page.faq.length === 0 && raws.some((s) => s.title.trim().toLowerCase() === "faq")) {
    throw new Error(`content/doodl/${file}: FAQ section has no parsable questions`);
  }

  cache.set(file, page);
  return page;
}
