/**
 * No event reaches a listener outside the queue: whatever a listener of a change does
 * (a setter, a selection, a gesture, a page being removed, a history clear), the events
 * of that act wait until the running set is done, and carry what was true when they
 * were made.
 */

import { describe, expect, it } from "vitest";
import type { DocumentEventName } from "../types";
import { addMarks, makeDoc, rect } from "./helpers";

type Doc = ReturnType<typeof makeDoc>["doc"];

const ALL: DocumentEventName[] = [
  "shapesChange", "change", "selectionChange", "historyChange", "historyApplied",
  "toolChange", "styleChange", "textStyleChange", "markerSettingsChange", "readOnlyChange",
  "activePageChange", "gestureChange", "gesturePreview", "locate",
];

/** Run `act` from the first shapesChange of a transaction; give the events in the order they fired. */
function fromListener(setup: (doc: Doc) => void, act: (doc: Doc) => void) {
  const { doc } = makeDoc();
  setup(doc);
  const log: string[] = [];
  const payloads: Record<string, unknown[]> = {};
  for (const name of ALL) {
    doc.on(name, ((...args: unknown[]) => {
      log.push(name);
      (payloads[name] ??= []).push(args);
    }) as never);
  }
  let ran = false;
  doc.on("shapesChange", () => {
    if (ran) return;
    ran = true;
    act(doc);
    // nothing of the act has fired yet: only the first shapesChange is in the log
    expect(log).toEqual(["shapesChange"]);
  });
  doc.transact("Outer", (b) => b.add("1", rect("outer", 80)));
  return { doc, log, payloads };
}

const OUTER = ["shapesChange", "change", "historyChange"];

describe("every event goes through the queue", () => {
  it("clearHistory: the outer historyChange keeps its payload (canUndo), then the clear's", () => {
    const { log, payloads } = fromListener(
      (doc) => addMarks(doc, [["1", rect("a")]]),
      (doc) => doc.clearHistory()
    );
    expect(log).toEqual([...OUTER, "historyChange"]);
    const [first, second] = payloads.historyChange as [[{ canUndo: boolean }], [{ canUndo: boolean }]];
    expect(first[0].canUndo).toBe(true);
    expect(second[0].canUndo).toBe(false);
  });

  it("select that changes the active page: selectionChange, then activePageChange, after the set", () => {
    const { log } = fromListener(
      (doc) => addMarks(doc, [["2", rect("b")]]),
      (doc) => {
        doc.select(["b"], { origin: "host" });
      }
    );
    expect(log).toEqual([...OUTER, "selectionChange", "activePageChange"]);
  });

  it("setActivePage in per-page history mode: activePageChange then the historyChange of the page", () => {
    const { doc } = makeDoc({ history: { mode: "per-page" } });
    const log: string[] = [];
    for (const name of ["shapesChange", "change", "historyChange", "activePageChange"] as const) {
      doc.on(name, (() => log.push(name)) as never);
    }
    let ran = false;
    doc.on("shapesChange", () => {
      if (ran) return;
      ran = true;
      doc.setActivePage(2);
      expect(log).toEqual(["shapesChange"]);
    });
    doc.transact("Outer", (b) => b.add("1", rect("outer")));
    expect(log).toEqual(["shapesChange", "change", "historyChange", "activePageChange", "historyChange"]);
  });

  it("removePage with discardShapes: its sync and historyChange come after the set", () => {
    const { log } = fromListener(
      (doc) => addMarks(doc, [["2", rect("b")]]),
      (doc) => doc.removePage(2, { discardShapes: true })
    );
    expect(log.slice(0, 3)).toEqual(OUTER);
    expect(log.slice(3)).toContain("shapesChange");
    expect(log.slice(3)).toContain("historyChange");
    expect(log.slice(3)).not.toContain("gestureChange");
  });

  it("a gesture that begins: gestureChange after the set", () => {
    const { log } = fromListener(
      () => {},
      (doc) => {
        doc.beginGesture("2", { kind: "draw" });
      }
    );
    expect(log.slice(0, 3)).toEqual(OUTER);
    // the outer set made a step (canUndo); a drawing gesture refuses undo, and historyChange
    // says so (engine stage 6a: the undo gate is the document's)
    expect(log.slice(3)).toEqual(["gestureChange", "activePageChange", "historyChange"]);
  });

  it("a gesture preview: gesturePreview after the set", () => {
    const { doc } = makeDoc();
    const g = doc.beginGesture("1", { kind: "draw" })!;
    const log: string[] = [];
    for (const name of ["shapesChange", "change", "historyChange", "gesturePreview"] as const) {
      doc.on(name, (() => log.push(name)) as never);
    }
    let ran = false;
    doc.on("shapesChange", () => {
      if (ran) return;
      ran = true;
      g.setPreview([rect("p", 5, 5, 8, 8)]);
      expect(log).toEqual(["shapesChange"]);
    });
    doc.transact("Outer", (b) => b.add("2", rect("outer")));
    expect(log).toEqual(["shapesChange", "change", "historyChange", "gesturePreview"]);
  });

  const setters: Array<[DocumentEventName, (doc: Doc) => void]> = [
    ["toolChange", (doc) => doc.setTool("rect")],
    ["styleChange", (doc) => doc.setStyle({ ...doc.style, fill: "#123456" })],
    ["textStyleChange", (doc) => doc.setTextStyle({ fontSize: 31 })],
    ["markerSettingsChange", (doc) => doc.setMarkerSettings({ glowExpand: 2 })],
    ["readOnlyChange", (doc) => doc.setReadOnly(true)],
    ["locate", (doc) => void doc.locate("outer")],
  ];
  for (const [name, act] of setters) {
    it(`${name} from a listener fires after the set`, () => {
      const { log } = fromListener(
        () => {},
        (doc) => {
          // "outer" does not exist yet while its own shapesChange runs? it does: the change is applied
          act(doc);
        }
      );
      expect(log.slice(0, 3)).toEqual(OUTER);
      expect(log[3]).toBe(name);
    });
  }

  it("the same acts outside any listener fire at once, as before", () => {
    const { doc } = makeDoc();
    const log: string[] = [];
    for (const name of ALL) doc.on(name, (() => log.push(name)) as never);
    doc.setTool("rect");
    doc.setTextStyle({ fontSize: 31 });
    expect(log).toEqual(["toolChange", "textStyleChange"]);
  });
});
