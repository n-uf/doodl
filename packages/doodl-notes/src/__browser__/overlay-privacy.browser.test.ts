/**
 * The words stored with a note never come from what a person typed.
 *
 * The overlay reads the words under the marks with the core's
 * `extractShapeText`, which reads every text node under its text layer,
 * `contenteditable` text included. `wordsUnder` therefore refuses a layer that
 * holds user input (a form control, an editable region, or a layer that
 * contains one), and the note then carries no `words` (the target is made
 * from the page's own text flow, which skips them).
 */

import { createRectShape, extractShapeText } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holdsUserInput, wordsUnder } from "../words";
import { loadPage, type LoadedPage } from "./harness";
import typedHtml from "./fixtures/typed-input.html?raw";

let page: LoadedPage;
let canvas: HTMLCanvasElement;

const SECRET = "my secret draft password hunter2 here";

beforeEach(async () => {
  page = await loadPage(typedHtml, 900, 900);
  const doc = page.doc;
  (doc.getElementById("who") as HTMLInputElement).value = "Typed Visitor Name 4711";
  (doc.getElementById("msg") as HTMLTextAreaElement).value = "Typed message body about refunds";
  doc.getElementById("draft")!.textContent = "Typed draft words in the editable span";
  // The probe from the review: a plain editable div holding a typed secret.
  const editor = doc.createElement("div");
  editor.id = "editor";
  editor.setAttribute("contenteditable", "true");
  editor.textContent = SECRET;
  doc.querySelector("main")!.append(editor);
  // A paragraph that is neither: the control.
  const plain = doc.createElement("p");
  plain.id = "plain";
  plain.textContent = "Plain page words about delivery";
  doc.querySelector("main")!.append(plain);
  // The overlay's canvas sits at the viewport's top-left.
  canvas = doc.createElement("canvas");
  canvas.style.cssText = "position:fixed;left:0;top:0;width:900px;height:900px;pointer-events:none";
  doc.body.append(canvas);
});

afterEach(() => page.cleanup());

/** A mark over the element, in viewport (= canvas) px. */
function markOver(selector: string) {
  const rect = page.get(selector).getBoundingClientRect();
  return createRectShape(rect.left, rect.top, rect.width, rect.height);
}

describe("why the guard exists", () => {
  it("the core reads an editable region's text when it is the text layer", () => {
    const editor = page.get("#editor");
    const rect = editor.getBoundingClientRect();
    const read = extractShapeText(markOver("#editor"), { textLayer: editor, scale: 1, offset: { x: rect.left, y: rect.top } });
    expect(read.content).toContain("hunter2");
  });
});

describe("wordsUnder", () => {
  it("reads the words of an ordinary paragraph", () => {
    const words = wordsUnder(page.doc, page.get("#plain"), [markOver("#plain")], canvas);
    expect(words).toContain("Plain page words about delivery");
  });

  it.each(["#editor", "#rich", "#rich p", "#rich a", "#draft", "#who", "#msg", "#topic", "#contact"])(
    "reads nothing from a layer that holds user input: %s",
    (selector) => {
      expect(wordsUnder(page.doc, page.get(selector), [markOver(selector)], canvas)).toBeUndefined();
    },
  );

  it("never returns the typed text, even for a mark that covers the whole form and the editor", () => {
    const marks = ["#contact", "#editor", "#plain"].map(markOver);
    for (const selector of ["#contact", "#editor", "main"]) {
      const words = wordsUnder(page.doc, page.get(selector), marks, canvas) ?? "";
      expect(words).not.toContain("hunter2");
      expect(words).not.toContain("Typed");
    }
  });

  it("reads nothing when the document is in design mode", () => {
    page.doc.designMode = "on";
    expect(wordsUnder(page.doc, page.get("#plain"), [markOver("#plain")], canvas)).toBeUndefined();
  });

  it("holdsUserInput is true for controls, editable regions and layers that contain one", () => {
    for (const selector of ["#who", "#draft", "#rich p", "#editor", "#contact", "main"]) {
      expect(holdsUserInput(page.get(selector)), selector).toBe(true);
    }
    expect(holdsUserInput(page.get("#plain"))).toBe(false);
    expect(holdsUserInput(page.get("h1"))).toBe(false);
  });
});
