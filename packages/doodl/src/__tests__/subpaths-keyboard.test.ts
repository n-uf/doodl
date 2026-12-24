// @vitest-environment jsdom
/** `@n-uf/doodl/keyboard`: which keys are commands, which stay with the page, and what a field is. */
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentOptions, KeyboardOptions } from "../contracts";
import { createHistory } from "../entries/history";
import { bindKeyboard, isEditableKeyboardTarget } from "../entries/keyboard";
import { box, type BoxShape, createBoxes, idsOn } from "../kernel/__tests__/harness";

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
  document.body.replaceChildren();
});

function setup(options: Partial<DocumentOptions<BoxShape>> = {}, keyboard?: KeyboardOptions, target: EventTarget = window) {
  const doc = createBoxes({ pages: [{ id: "main", shapes: [box("a"), box("b")] }], history: createHistory(), ...options });
  ends.push(bindKeyboard(doc, target, keyboard));
  return doc;
}

/** Presses a key. Gives the event, to see whether its own effect was prevented. */
function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}
const isTaken = (...args: Parameters<typeof press>): boolean => press(...args).defaultPrevented;

/** Puts HTML on the page and gives its element with the id `at`. */
function html(markup: string): Element {
  document.body.innerHTML = markup;
  return document.getElementById("at")!;
}
/** An element with a shadow root and a field in it. */
function shadowField(mode: ShadowRootMode, tag = "div"): { readonly host: HTMLElement; readonly field: HTMLInputElement } {
  const host = document.body.appendChild(document.createElement(tag));
  const field = document.createElement("input");
  host.attachShadow({ mode }).append(field);
  return { host, field };
}

describe("isEditableKeyboardTarget", () => {
  it.each([
    [true, `<input id="at">`],
    [true, `<textarea id="at"></textarea>`],
    [true, `<select id="at"></select>`],
    [true, `<div contenteditable id="at"></div>`],
    [true, `<div contenteditable="plaintext-only" id="at"></div>`],
    [true, `<div contenteditable="TRUE"><p><b id="at">x</b></p></div>`],
    [true, `<div role="textbox" id="at"></div>`],
    [true, `<div role="combobox"><button id="at"></button></div>`],
    [true, `<div role="searchbox group" id="at"></div>`],
    [false, `<div id="at"></div>`],
    [false, `<button id="at"></button>`],
    [false, `<div role="button textbox" id="at"></div>`],
    [false, `<div contenteditable="false" id="at"></div>`],
    [false, `<div contenteditable><div contenteditable="false"><button id="at"></button></div></div>`],
    [true, `<div contenteditable="false"><div contenteditable id="at"></div></div>`],
    [false, `<div contenteditable="nonsense" id="at"></div>`],
    [false, `<label>Name <span id="at">x</span> <input></label>`],
  ])("%s for %s", (expected, markup) => {
    const target = html(markup);
    // of the element, and of an event as it is heard at the window
    expect(isEditableKeyboardTarget(target)).toBe(expected);
    const seen = vi.fn((event: Event) => isEditableKeyboardTarget(event));
    window.addEventListener("keydown", seen, { once: true });
    press("x", {}, target);
    expect(seen).toHaveLastReturnedWith(expected);
  });

  it("is false for nothing, a window and a document", () => {
    expect([null, window, document].map((target) => isEditableKeyboardTarget(target))).toEqual([false, false, false]);
  });

  it("believes the browser's own word", () => {
    expect(isEditableKeyboardTarget({ tagName: "P", isContentEditable: true } as unknown as EventTarget)).toBe(true);
  });

  it("finds a field in a shadow root by the event's path, and by the field itself", () => {
    const { host, field } = shadowField("open");
    const seen: unknown[] = [];
    window.addEventListener("keydown", (event) => seen.push(event.target, isEditableKeyboardTarget(event), isEditableKeyboardTarget(event.target)), { once: true });
    press("x", {}, field);
    // (the target a listener outside sees is the host: the path has to be asked)
    expect(seen).toEqual([host, true, false]);
    expect(isEditableKeyboardTarget(field)).toBe(true);
  });

  it("finds an editable element that holds the shadow root", () => {
    const editor = html(`<div contenteditable><div id="at"></div></div>`);
    const inner = editor.attachShadow({ mode: "open" }).appendChild(document.createElement("button"));
    expect(isEditableKeyboardTarget(inner)).toBe(true);
  });

  it("takes a component it cannot look into for a field, but not the one that is listened to", () => {
    const { host, field } = shadowField("closed", "my-field");
    const heard = (at: EventTarget): boolean => {
      let result = false;
      at.addEventListener("keydown", (event) => (result = isEditableKeyboardTarget(event)), { once: true });
      press("x", {}, field);
      return result;
    };
    expect([heard(window), heard(host)]).toEqual([true, false]);
  });

  it("still answers when the event is over", () => {
    const { field } = shadowField("open");
    const inLight = press("x", {}, html(`<textarea id="at"></textarea>`));
    expect(inLight.composedPath()).toEqual([]);
    expect(isEditableKeyboardTarget(inLight)).toBe(true);
    expect(field.isConnected).toBe(false);
  });
});

describe("undo and redo", () => {
  it.each([
    ["undo", "z", { ctrlKey: true }],
    ["undo", "z", { metaKey: true }],
    ["undo", "Z", { ctrlKey: true }],
    ["undo", "я", { ctrlKey: true, code: "KeyZ" }],
    ["redo", "Z", { metaKey: true, shiftKey: true }],
    ["redo", "z", { ctrlKey: true, shiftKey: true }],
    ["redo", "y", { ctrlKey: true }],
    [null, "z", {}],
    [null, "y", { ctrlKey: true, shiftKey: true }],
    [null, "z", { ctrlKey: true, altKey: true }],
    [null, "ż", { ctrlKey: true, altKey: true, code: "KeyZ" }],
    [null, ";", { ctrlKey: true, code: "KeyZ" }],
  ])("%s by %s %o", (command, key, init) => {
    const doc = setup();
    doc.transact("One", (tx) => tx.update("a", { x: 1 }));
    doc.transact("Two", (tx) => tx.update("a", { x: 2 }));
    doc.undo();
    expect(isTaken(key, init)).toBe(command !== null);
    expect(doc.getShape("a")!.x).toBe(command === "undo" ? 0 : command === "redo" ? 2 : 1);
  });

  it("leave the key to the page when there is nothing to undo", () => {
    setup();
    expect([isTaken("z", { ctrlKey: true }), isTaken("y", { ctrlKey: true })]).toEqual([false, false]);
  });

  it("are the host's where the document has no history, whatever is pressed", async () => {
    const anyPress = fc.record({
      key: fc.constantFrom("z", "Z", "y", "Y", "я"),
      ctrlKey: fc.boolean(),
      metaKey: fc.boolean(),
      shiftKey: fc.boolean(),
      altKey: fc.boolean(),
    });
    await fc.assert(
      fc.property(fc.array(anyPress, { minLength: 1, maxLength: 10 }), (presses) => {
        const doc = setup({ history: false });
        doc.select(["a"]);
        doc.transact("Move", (tx) => tx.update("a", { x: 5 }));
        const calls = [vi.spyOn(doc, "undo"), vi.spyOn(doc, "redo")];
        const before = doc.getSnapshot();
        for (const { key, ...init } of presses) {
          const event = new KeyboardEvent("keydown", { key, ...init, code: "KeyZ", bubbles: true, cancelable: true });
          const prevent = vi.spyOn(event, "preventDefault");
          document.body.dispatchEvent(event);
          expect(prevent).not.toHaveBeenCalled();
          expect(event.defaultPrevented).toBe(false);
        }
        for (const call of calls) expect(call).not.toHaveBeenCalled();
        expect(doc.getSnapshot()).toBe(before);
      })
    );
  });
});

describe("escape", () => {
  it("ends the gesture first, then the selection, then is the page's", () => {
    const doc = setup();
    doc.select(["a"]);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "main", cancel });
    expect(isTaken("Escape")).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect([doc.hasGesture, doc.getSelection().ids]).toEqual([false, ["a"]]);
    // held down it does not go on to the selection
    expect(isTaken("Escape", { repeat: true })).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(isTaken("Escape")).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
    expect(isTaken("Escape")).toBe(false);
  });
});

describe("the other commands", () => {
  it.each(["Delete", "Backspace"])("%s deletes the selection", (key) => {
    const doc = setup();
    expect(isTaken(key)).toBe(false);
    doc.select(["a"]);
    expect(isTaken(key, { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(isTaken(key)).toBe(true);
    expect(idsOn(doc)).toEqual(["b"]);
  });

  it("does nothing to a document that is only read, and leaves the keys", () => {
    const doc = setup({ readOnly: true });
    doc.select(["a"]);
    expect([isTaken("Delete"), isTaken("ArrowUp"), isTaken("z", { ctrlKey: true })]).toEqual([false, false, false]);
    expect(idsOn(doc)).toEqual(["a", "b"]);
  });

  it("Ctrl or Cmd and A select all, where there is something", () => {
    const doc = setup();
    expect(isTaken("a", { metaKey: true })).toBe(true);
    expect(doc.getSelection().ids).toEqual(["a", "b"]);
    expect([isTaken("a"), isTaken("A", { ctrlKey: true, shiftKey: true })]).toEqual([false, false]);
    ends.pop()!();
    setup({ pages: [{ id: "main" }] });
    expect(isTaken("a", { ctrlKey: true })).toBe(false);
  });

  it("arrows move by 1, with Shift by 10, or as it is set", () => {
    const doc = setup();
    expect(isTaken("ArrowRight")).toBe(false);
    doc.select(["a"]);
    for (const [key, shiftKey] of [["ArrowRight", false], ["ArrowDown", true], ["ArrowLeft", true], ["ArrowUp", false]] as const) {
      expect(isTaken(key, { shiftKey })).toBe(true);
    }
    expect(doc.getShape("a")).toMatchObject({ x: -9, y: 9 });
    expect([isTaken("ArrowLeft", { altKey: true }), isTaken("ArrowLeft", { metaKey: true })]).toEqual([false, false]);
    ends.pop()!();
    const own = setup({}, { nudgeStep: 0.5, nudgeStepShift: 4 });
    own.select(["a"]);
    press("ArrowRight");
    press("ArrowDown", { shiftKey: true });
    expect(own.getShape("a")).toMatchObject({ x: 0.5, y: 4 });
  });
});

describe("whose key it is", () => {
  it("a field's, also in a shadow root", () => {
    const doc = setup();
    doc.select(["a"]);
    const { field } = shadowField("open");
    const closed = shadowField("closed", "my-field");
    for (const at of [field, closed.field, document.body.appendChild(document.createElement("textarea"))]) {
      expect(["Backspace", "Escape", "ArrowLeft"].map((key) => isTaken(key, {}, at))).toEqual([false, false, false]);
      expect(isTaken("a", { ctrlKey: true }, at)).toBe(false);
    }
    expect([idsOn(doc), doc.getSelection().ids]).toEqual([["a", "b"], ["a"]]);
  });

  it("as `accept` says, in place of that", () => {
    const accept = vi.fn((event: KeyboardEvent) => (event.composedPath()[0] as Element).id === "at");
    const doc = setup({}, { accept });
    doc.select(["a", "b"]);
    const field = html(`<input id="at">`);
    expect(isTaken("Backspace")).toBe(false);
    expect(isTaken("Backspace", {}, field)).toBe(true);
    expect(idsOn(doc)).toEqual([]);
    // (asked for commands only)
    press("x");
    expect(accept).toHaveBeenCalledTimes(2);
  });

  it("only of the commands that are wanted", () => {
    const doc = setup({}, { commands: ["escape"] });
    doc.select(["a"]);
    expect(["Delete", "ArrowUp", "Escape"].map((key) => isTaken(key))).toEqual([false, false, true]);
    expect(idsOn(doc)).toEqual(["a", "b"]);
  });

  it("not one that somebody has used, or that writes a character of several keys", () => {
    const doc = setup();
    doc.select(["a"]);
    const at = html(`<button id="at"></button>`);
    at.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    press("Delete", {}, at);
    press("Delete", { isComposing: true }, at);
    expect(idsOn(doc)).toEqual(["a", "b"]);
  });

  it("those heard at the target, until it ends", () => {
    const board = document.createElement("div");
    const doc = setup({}, {}, board);
    document.body.append(board);
    doc.select(["a", "b"]);
    expect(isTaken("Delete")).toBe(false);
    doc.select(["a"]);
    expect(isTaken("Delete", {}, board)).toBe(true);
    ends.pop()!();
    doc.select(["b"]);
    expect(isTaken("Delete", {}, board)).toBe(false);
    expect(idsOn(doc)).toEqual(["b"]);
  });
});
