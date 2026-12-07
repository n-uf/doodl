import { describe, expect, it } from "vitest";
import { loadPage } from "./content";
import { faqJsonLd, faqText, serializeJsonLd } from "./jsonld";

// Google reads an FAQ Answer's text as HTML: a raw `<Doodl />` there would be taken for a tag and dropped.
describe("FAQ JSON-LD keeps component names as text", () => {
  it("escapes angle brackets", () => {
    expect(faqText("mount <Doodl />, and call exportJSON()")).toBe("mount &lt;Doodl /&gt;, and call exportJSON()");
    expect(faqText("read & write the literal &lt;")).toBe("read &amp; write the literal &amp;lt;");
  });

  it("the docs hub's answer names <Doodl /> as escaped text", () => {
    const faq = faqJsonLd(loadPage("docs.md"));
    const texts = faq!.mainEntity.map((q) => q.acceptedAnswer.text).join(" ");
    expect(texts).toContain("mount &lt;Doodl /&gt;, and call");
    expect(texts).not.toMatch(/<[a-zA-Z]/);
    expect(serializeJsonLd(faq)).not.toContain("<");
  });
});
