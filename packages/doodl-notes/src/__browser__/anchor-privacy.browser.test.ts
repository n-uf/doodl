/**
 * No input value, form content or editable text may ever appear in a target.
 *
 * The fixture has a form with defaults (a `value` attribute, textarea text, a
 * selected option, an editable span). The tests type over them through the DOM
 * properties, the way a person does, and then make targets over the form, over
 * each control and over the whole page.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTarget, resolveTarget } from "../anchor";
import { fingerprintOf } from "../generated";
import { boxOf } from "./harness";
import { loadPage, type LoadedPage } from "./harness";
import typedHtml from "./fixtures/typed-input.html?raw";

let page: LoadedPage;

/** Everything a person typed or chose, and every default that sat in a control. */
const TYPED = {
  who: "Typed Visitor Name 4711",
  mail: "typed.person@example.test",
  secret: "hunter2-typed-passphrase",
  message: "Typed message body about refunds",
  draft: "Typed draft words in the editable span",
  richWords: "Typed rich words about taxes",
  richLink: "typed rich link about taxes",
};
const DEFAULTS = [
  "Default Visitor Name",
  "Default message text",
  "Editable draft text",
  "Feature request",
  "Billing question",
  // Attributes on a control or in an editable region, which may echo what was typed.
  "jane.typed@example.test",
  "sticky default",
  "typed title echo",
  "Rich draft",
  "First line",
  "Typed link label",
  "rich-doc",
  "ref-1",
  "Rich typed paragraph words",
  "rich typed link text",
];

beforeEach(async () => {
  page = await loadPage(typedHtml, 900, 900);
  const doc = page.doc;
  (doc.getElementById("who") as HTMLInputElement).value = TYPED.who;
  (doc.getElementById("mail") as HTMLInputElement).value = TYPED.mail;
  (doc.getElementById("secret") as HTMLInputElement).value = TYPED.secret;
  (doc.getElementById("msg") as HTMLTextAreaElement).value = TYPED.message;
  (doc.getElementById("topic") as HTMLSelectElement).value = "Billing question";
  doc.getElementById("draft")!.textContent = TYPED.draft;
  // A rich editor: typing replaces text in nested elements.
  const line = doc.querySelector("#rich p") as HTMLElement;
  (line.firstChild as Text).data = `${TYPED.richWords} `;
  (line.querySelector("a") as HTMLElement).textContent = TYPED.richLink;
});

afterEach(() => page.cleanup());

const secrets = () => [...Object.values(TYPED), ...DEFAULTS];

function expectClean(json: string, where: string) {
  for (const secret of secrets()) expect(json, `"${secret}" leaked into ${where}`).not.toContain(secret);
}

describe("no input value appears in a target", () => {
  it("holds for a note drawn on the form", async () => {
    const target = createTarget(boxOf(page.get("#contact")), { document: page.doc });
    expectClean(JSON.stringify(target), "the form's target");
    // The form is found by its (non-generated) id, and its labels are kept: they are page text.
    expect(target.selectors[0]).toEqual({ type: "CssSelector", value: "#contact" });
    expect(target.element).toMatchObject({ tag: "form", role: "form", attributes: { "data-testid": "contact-form" } });
  });

  it.each(["#who", "#mail", "#secret", "#topic", "#msg", "#draft"])("holds for a note on %s", async (selector) => {
    const el = page.get(selector);
    const target = createTarget(boxOf(el), { document: page.doc });
    expectClean(JSON.stringify(target), `the target of ${selector}`);
    // Whatever anchor was chosen, it has a selector and facts.
    expect(target.selectors.length).toBeGreaterThan(0);
    expect(target.element?.tag).toBeDefined();
  });

  it("holds for a note on a paragraph or a link inside a rich editor (an editable ancestor)", async () => {
    for (const selector of ["#rich", "#rich p", "#rich a", "#peek"]) {
      const el = page.get(selector);
      const target = createTarget(boxOf(el), { document: page.doc });
      const json = JSON.stringify(target);
      expectClean(json, `the target of ${selector}`);
      if (selector.startsWith("#rich ")) {
        // Inside the editor nothing of the text is read, and no attribute but an id or a test attribute is used.
        expect(target.selectors.some((s) => s.type === "TextQuoteSelector")).toBe(false);
        expect(target.fingerprint).toBe(fingerprintOf(""));
        expect(target.element?.name).toBeUndefined();
        expect(target.element?.nearbyText).toBeUndefined();
        expect(json).not.toMatch(/aria-label|data-line|data-ref/);
      }
      // The selector still finds the element.
      const css = target.selectors.find((s) => s.type === "CssSelector") as { value: string };
      expect(page.doc.querySelector(css.value)).toBe(el);
    }
  });

  it("does not read an editable region through aria-labelledby", async () => {
    const target = createTarget(boxOf(page.get("#peek")), { document: page.doc });
    // The label points at the editor, which is not read: the name is the button's own text.
    expect(target.element).toMatchObject({ tag: "button", name: "Peek" });
  });

  it("holds when the whole document is in design mode", async () => {
    page.doc.designMode = "on";
    const target = createTarget(boxOf(page.get("h1")), { document: page.doc });
    expect(target.selectors.some((s) => s.type === "TextQuoteSelector")).toBe(false);
    expect(target.fingerprint).toBe(fingerprintOf(""));
    expect(target.element?.name).toBeUndefined();
  });

  it("never turns a data-* value on a control, or a value-like data-* anywhere, into a selector", async () => {
    const extra = page.get("#extra");
    const named = createTarget(boxOf(extra), { document: page.doc });
    expect(named.element?.name).toBe("Reference"); // its label, not its title
    extra.removeAttribute("id"); // so no id wins first
    const control = createTarget(boxOf(extra), { document: page.doc });
    const controlJson = JSON.stringify(control);
    expectClean(controlJson, "the target of an input with data-* values");
    expect(controlJson).not.toMatch(/data-value|data-note-text|data-track|title/);
    expect(control.element?.name).toBeUndefined(); // the label no longer points at it, and `title` is not read

    // On an ordinary element a value-like data-* name is still refused; a plain hook is used.
    const div = page.doc.createElement("div");
    div.setAttribute("data-value", "jane.typed@example.test");
    div.setAttribute("data-default-text", "sticky default");
    div.setAttribute("data-initial", "x");
    div.setAttribute("data-original-content", "y");
    div.setAttribute("data-index", "3");
    div.setAttribute("data-row-index", "4");
    div.setAttribute("data-key", "k1");
    div.setAttribute("data-position", "5");
    div.textContent = "A plain block.";
    div.style.cssText = "height:30px";
    page.get("main").appendChild(div);
    const before = createTarget(boxOf(div), { document: page.doc });
    expect(JSON.stringify(before.selectors)).not.toMatch(/data-(value|default-text|initial|original-content|index|row-index|key|position)/);
    div.setAttribute("data-section", "plain-block");
    const after = createTarget(boxOf(div), { document: page.doc });
    expect(after.selectors[0]).toEqual({ type: "CssSelector", value: '[data-section="plain-block"]' });
  });

  it("holds for a note on the whole page and for a note in the margin", async () => {
    const whole = createTarget({ x: 0, y: 0, width: 900, height: 900 }, { document: page.doc });
    expectClean(JSON.stringify(whole), "the page target");
    const margin = createTarget({ x: 2, y: 200, width: 10, height: 10 }, { document: page.doc });
    expectClean(JSON.stringify(margin), "the margin target");
  });

  it("holds when the caller passes the typed text as the words under the marks", async () => {
    const target = createTarget(boxOf(page.get("#who")), { document: page.doc, words: TYPED.who });
    expectClean(JSON.stringify(target), "a target made with typed words");
    expect(target.selectors.some((s) => s.type === "TextQuoteSelector")).toBe(false);
  });

  it("holds for every element in the page", async () => {
    const all = Array.from(page.doc.body.getElementsByTagName("*")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    for (const el of all) {
      const target = createTarget(boxOf(el), { document: page.doc });
      expectClean(JSON.stringify(target), `the target of <${el.localName}>`);
    }
  });

  it("names a control by its label or placeholder, never by its value", async () => {
    const who = createTarget(boxOf(page.get("#who")), { document: page.doc });
    // The note box on the input can resolve to the input itself.
    expect(who.element).toMatchObject({ tag: "input", role: "textbox", name: "Your name" });
    const secret = createTarget(boxOf(page.get("#secret")), { document: page.doc });
    expect(secret.element).toMatchObject({ tag: "input", name: "Passphrase" });
    const mail = page.get("#mail");
    page.doc.querySelector('label[for="mail"]')?.remove();
    const noLabel = createTarget(boxOf(mail), { document: page.doc });
    expect(noLabel.element?.name).toBe("you@example.test"); // the placeholder, an authored hint
  });

  it("keeps the fingerprint the same before and after typing, so a typed form still resolves exactly", async () => {
    const form = page.get("#contact");
    const target = createTarget(boxOf(form), { document: page.doc });
    (page.doc.getElementById("who") as HTMLInputElement).value = "Someone else entirely";
    (page.doc.getElementById("msg") as HTMLTextAreaElement).value = "A different message";
    page.doc.getElementById("draft")!.textContent = "Edited again";
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(form);
  });
});
