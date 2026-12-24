// @vitest-environment jsdom
/** Who changed the selection: the `origin` of `selectionChange`, and what the calls that select give back. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SelectionChangeEvent } from "../contracts";
import { createHistory } from "../entries/history";
import { bindKeyboard } from "../entries/keyboard";
import { box, createBoxes } from "../kernel/__tests__/harness";
import { click, drag, installBrowser, mount, plate } from "../view/__tests__/harness";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

interface Source {
  on(name: "selectionChange", listener: (event: SelectionChangeEvent) => void): () => void;
}
/** What was told since the last look: the origin, and the ids. */
function record(doc: Source): () => string[] {
  const told: string[] = [];
  doc.on("selectionChange", ({ origin, ids }) => told.push(`${origin}: ${ids.join()}`));
  return () => told.splice(0);
}
const setup = () => {
  const doc = createBoxes({ pages: [{ id: "p1", shapes: [box("a"), box("b")] }, { id: "p2", shapes: [box("c")] }], history: createHistory() });
  return { doc, told: record(doc) };
};

describe("the calls that select", () => {
  it("are the host's unless they say so, and give back whether the selection is another one", () => {
    const { doc, told } = setup();
    expect(doc.select(["a"])).toBe(true);
    expect(doc.select(["b"], "add", { origin: "mine" })).toBe(true);
    expect(doc.selectAll("p2")).toBe(true);
    expect(doc.selectAll(undefined, { origin: "mine" })).toBe(true);
    expect(doc.clearSelection({ origin: "mine" })).toBe(true);
    expect(doc.select(["a"], "toggle")).toBe(true);
    expect(doc.clearSelection()).toBe(true);
    expect(told()).toEqual(["host: a", "mine: a,b", "host: c", "mine: a,b", "mine: ", "host: a", "host: "]);
  });

  it("tell nobody, and say so, when it is the selection already", () => {
    const { doc, told } = setup();
    expect(doc.clearSelection()).toBe(false);
    doc.select(["a"]);
    told();
    const before = doc.getSelection();
    expect([doc.select(["a"]), doc.select(["a", "nobody"]), doc.select([], "add"), doc.select(["a"], "add", { origin: "user" })]).toEqual([false, false, false, false]);
    expect(told()).toEqual([]);
    expect(doc.getSelection()).toBe(before);
  });

  it("have the shapes by page in the event, as the document has them by then", () => {
    const { doc } = setup();
    const events: SelectionChangeEvent[] = [];
    doc.on("selectionChange", (event) => {
      expect({ ids: event.ids, byPage: event.byPage }).toEqual(doc.getSelection());
      events.push(event);
    });
    doc.select(["a", "c"], "replace", { origin: "mine" });
    expect(events).toHaveLength(1);
    expect([...events[0]!.byPage]).toEqual([["p1", ["a"]], ["p2", ["c"]]]);
  });

  it("are a part of the transaction they are made in", () => {
    const { doc, told } = setup();
    let given: boolean | undefined;
    doc.transact("Both", (tx) => {
      tx.update("a", { x: 5 });
      given = doc.select(["a"], "replace", { origin: "mine" });
    }, { origin: "sync" });
    expect(given).toBe(false);
    expect(told()).toEqual(["sync: a"]);
  });
});

describe("a transaction", () => {
  it("gives the selection its origin, also when it takes selected shapes away", () => {
    const { doc, told } = setup();
    doc.transact("Pick", (tx) => tx.select(["a", "b"]));
    doc.transact("Pick", (tx) => tx.select(["a"]), { origin: "user" });
    doc.transact("Sync", (tx) => tx.remove("a"), { origin: "sync" });
    doc.transact("Nothing of it", (tx) => tx.update("b", { x: 1 }), { origin: "user" });
    expect(told()).toEqual(["host: a,b", "user: a", "sync: "]);
  });

  it("of undo and redo is theirs, and of a host's own undo the word it gives", () => {
    const { doc, told } = setup();
    const add = doc.transact("Add", (tx) => {
      tx.add("p1", box("new"));
      tx.select(["new"]);
    }, { origin: "user" })!;
    doc.undo();
    doc.redo();
    expect(told()).toEqual(["user: new", "undo: ", "redo: new"]);
    doc.applyPatches(add.patches, "undo", { origin: "host-undo", selection: ["b"] });
    expect(told()).toEqual(["host-undo: b"]);
    doc.applyPatches(add.patches, "redo", { selection: ["new"] });
    expect(told()).toEqual(["redo: new"]);
  });

  it("of deleting the selection is the user's, and a page that is taken away the host's", () => {
    const { doc, told } = setup();
    doc.select(["a", "c"]);
    told();
    doc.removePage("p2");
    doc.deleteSelection();
    expect(told()).toEqual(["host: a", "user: "]);
  });
});

describe("the user", () => {
  it("selects by the pointer", () => {
    const { doc, canvas } = mount([plate("a", 100, 100, 50, 50), plate("b", 300, 100, 50, 50)]);
    const told = record(doc);
    click(canvas, 125, 125);
    click(canvas, 325, 125, { shiftKey: true });
    // one of several, by a click on it
    click(canvas, 125, 125);
    click(canvas, 600, 600);
    drag(canvas, [90, 90], [400, 200]);
    drag(canvas, [600, 600], [700, 700]);
    expect(told()).toEqual(["user: a", "user: a,b", "user: a", "user: ", "user: a,b", "user: "]);
  });

  it("selects by keys", () => {
    const { doc, told } = setup();
    const off = bindKeyboard(doc, window);
    const press = (key: string, init: KeyboardEventInit = {}): boolean => {
      const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...init });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press("a", { ctrlKey: true })).toBe(true);
    expect(press("a", { ctrlKey: true })).toBe(true);
    expect(press("Escape")).toBe(true);
    expect(press("Escape")).toBe(false);
    off();
    expect(told()).toEqual(["user: a,b", "user: "]);
  });
});
