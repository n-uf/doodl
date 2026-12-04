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
};
const DEFAULTS = ["Default Visitor Name", "Default message text", "Editable draft text", "Feature request", "Billing question"];

beforeEach(async () => {
  page = await loadPage(typedHtml, 900, 900);
  const doc = page.doc;
  (doc.getElementById("who") as HTMLInputElement).value = TYPED.who;
  (doc.getElementById("mail") as HTMLInputElement).value = TYPED.mail;
  (doc.getElementById("secret") as HTMLInputElement).value = TYPED.secret;
  (doc.getElementById("msg") as HTMLTextAreaElement).value = TYPED.message;
  (doc.getElementById("topic") as HTMLSelectElement).value = "Billing question";
  doc.getElementById("draft")!.textContent = TYPED.draft;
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
