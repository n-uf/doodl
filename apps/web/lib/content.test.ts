import type { Tokens } from "marked";
import { Lexer } from "marked";
import { describe, expect, it } from "vitest";
import { inlineText, linkItem, loadPage } from "./content";

const items = (md: string): Tokens.ListItem[] => (new Lexer().lex(md)[0] as Tokens.List).items;

describe("linkItem", () => {
  it("takes a link and its description apart, without the colon", () => {
    const [item] = items("- [How to](/how): four ways, with `code`, compared.");
    const parts = linkItem(item!)!;
    expect(inlineText(parts.link.tokens)).toBe("How to");
    expect(parts.link.href).toBe("/how");
    expect(inlineText(parts.description)).toBe("four ways, with code, compared.");
  });

  it("reads a description that begins with code", () => {
    const [item] = items("- [Save](/save): `exportJSON()` and back.");
    const { description } = linkItem(item!)!;
    expect(description[0]!.type).toBe("codespan");
    expect(inlineText(description)).toBe("exportJSON() and back.");
  });

  it("accepts a link alone and refuses other shapes", () => {
    const [bare, lead, tail] = items("- [Docs](/docs)\n- Read [this](/a): now\n- [Docs](/docs) and more");
    expect(linkItem(bare!)!.description).toEqual([]);
    expect(linkItem(lead!)).toBeNull();
    expect(linkItem(tail!)).toBeNull();
  });

  // one item in another shape would turn the blog's cards back into a plain list
  it("reads every article of the blog index", () => {
    const list = loadPage("blog.md").sections[0]!.tokens.find((t) => t.type === "list") as Tokens.List;
    const parts = list.items.map(linkItem);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(inlineText(p?.description)).not.toBe("");
  });
});
