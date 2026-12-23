import { describe, expect, it } from "vitest";
import { smallPhoneHtml } from "./small";

describe("the small phone's HTML", () => {
  const html = smallPhoneHtml({ bubble: "Tap <me> & see", bubbleOut: "Back", time: "9:41" });

  it("escapes the words", () => {
    expect(html).toContain("Tap &lt;me&gt; &amp; see");
    expect(html).not.toContain("<me>");
  });

  it("shows a page of the site's own in place of the lines", () => {
    const own = smallPhoneHtml({ bubble: "", bubbleOut: "", time: "" }, "<svg></svg>");
    expect(own).toContain('<span class="pp-page"><svg></svg></span>');
    expect(html).toContain('<span class="pp-page"><i></i><i></i><i></i><svg');
  });

  it("is a picture: the control's own label is its name", () => {
    expect(html.match(/^<span class="pp-mini" aria-hidden="true">/)).toBeTruthy();
    expect(html).toContain('class="pp-bubble" aria-hidden="true"');
  });
});
