/**
 * `history: false` through the React bindings (i1283): `useAnnotationDocument`
 * and `AnnotationDocumentProvider` make a document that keeps no history, its
 * undo and redo keys reach the host through `useAnnotationDocumentRoot`, the
 * controller facade answers as an empty history, and the option is read once,
 * when the document is made.
 */

import type { AnnotationDocument, DocumentHistoryState, DrawShape } from "@n-uf/doodl";
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnnotationDocumentProvider,
  useAnnotationDocument,
  useAnnotationDocumentContext,
  useAnnotationDocumentRoot,
  type UseAnnotationDocumentOptions,
} from "../document-annotation";
import { PageAnnotationController } from "../page-annotation-controller";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rect = (id: string, x = 10, y = 10): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y,
    width: 20,
    height: 20,
    style: { stroke: "#000", strokeWidth: 1, fill: "none", opacity: 1 },
  }) as unknown as DrawShape;

/** A canvas whose 2D context swallows every call (jsdom has none). */
function fakeCanvas(): HTMLCanvasElement {
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "getTransform"
          ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
          : typeof prop === "string"
            ? () => {}
            : undefined,
      set: () => true,
    },
  );
  const canvas = document.createElement("canvas");
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
  return canvas;
}

let container: HTMLDivElement;
let root: Root;
const heard: { key: string; prevented: boolean }[] = [];
const onWindowKey = (e: KeyboardEvent): void => {
  heard.push({ key: e.key, prevented: e.defaultPrevented });
};

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  heard.length = 0;
  window.addEventListener("keydown", onWindowKey);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.removeEventListener("keydown", onWindowKey);
  vi.unstubAllGlobals();
});

/** A host: the hook's document, its root bound to a div. */
function Host(props: {
  options: UseAnnotationDocumentOptions;
  onDoc: (doc: AnnotationDocument) => void;
}): React.ReactElement {
  const doc = useAnnotationDocument(props.options);
  const rootRef = useAnnotationDocumentRoot(doc);
  useEffect(() => {
    props.onDoc(doc);
  });
  return <div ref={rootRef} data-testid="doc-root" />;
}

function render(options: UseAnnotationDocumentOptions, key = "a"): AnnotationDocument {
  let doc: AnnotationDocument | null = null;
  act(() => {
    root.render(<Host key={key} options={options} onDoc={(d) => (doc = d)} />);
  });
  return doc!;
}

const docRoot = (): HTMLElement => container.querySelector<HTMLElement>('[data-testid="doc-root"]')!;

function press(target: HTMLElement, key: string, init: { ctrl?: boolean; meta?: boolean; shift?: boolean }): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: init.ctrl ?? false,
    metaKey: init.meta ?? false,
    shiftKey: init.shift ?? false,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("useAnnotationDocument({ history: false })", () => {
  it("keeps no history, never calls onHistoryChange, and leaves the undo and redo keys to the host", () => {
    const onHistoryChange = vi.fn<(state: DocumentHistoryState) => void>();
    const doc = render({ history: false, onHistoryChange, pages: [{ id: 1, width: 100, height: 100 }] });
    act(() => {
      doc.transact("Add", (b) => b.add(1, rect("a")));
    });
    expect(doc.canUndo(), "hook history: false keeps no history").toBe(false);
    expect(doc.undo(), "hook history: false keeps no history").toBe(false);
    expect(onHistoryChange, "hook history: false never calls onHistoryChange").not.toHaveBeenCalled();

    docRoot().focus();
    for (const [key, init] of [
      ["z", { ctrl: true }],
      ["z", { meta: true }],
      ["Z", { ctrl: true, shift: true }],
      ["y", { meta: true }],
    ] as const) {
      const event = press(docRoot(), key, init);
      expect(event.defaultPrevented, `hook history: false: ${key} is not prevented`).toBe(false);
    }
    expect(heard.map((h) => h.prevented), "hook history: false: the host's window listener hears every key").toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(doc.getShape("a"), "hook history: false: the keys change nothing").toBeDefined();
  });

  it("left out, the hook keeps today's history and keys", () => {
    const onHistoryChange = vi.fn<(state: DocumentHistoryState) => void>();
    const doc = render({ onHistoryChange, pages: [{ id: 1, width: 100, height: 100 }] });
    act(() => {
      doc.transact("Add", (b) => b.add(1, rect("a")));
    });
    expect(onHistoryChange, "hook default: onHistoryChange fires").toHaveBeenCalledTimes(1);
    docRoot().focus();
    const event = press(docRoot(), "z", { ctrl: true });
    expect(event.defaultPrevented, "hook default: Ctrl+Z is the document's").toBe(true);
    expect(doc.getShape("a"), "hook default: Ctrl+Z undoes").toBeUndefined();
  });

  it("is read once: a later value changes neither the document nor its history", () => {
    const off = render({ history: false });
    const sameOff = render({});
    expect(sameOff, "creation only: the same document").toBe(off);
    act(() => {
      off.transact("Add", (b) => b.add(1, rect("a")));
    });
    expect(off.canUndo(), "creation only: still no history").toBe(false);

    const kept = render({}, "b");
    act(() => {
      kept.transact("Add", (b) => b.add(1, rect("a")));
    });
    const sameKept = render({ history: false }, "b");
    expect(sameKept, "creation only: the same document").toBe(kept);
    expect(kept.canUndo(), "creation only: the history it was made with").toBe(true);
  });

  it("made again with history: false, the new document restores nothing", () => {
    const kept = render({}, "first");
    act(() => {
      kept.transact("Add", (b) => b.add(1, rect("a")));
    });
    expect(kept.canUndo()).toBe(true);
    const again = render({ history: false, shapes: new Map([["1", kept.getPageShapes("1")]]) }, "second");
    expect(again, "made again: a new document").not.toBe(kept);
    expect(again.getShape("a"), "made again: the marks are there").toBeDefined();
    expect(again.undo(), "made again with history: false: undo restores nothing").toBe(false);
    expect(again.getShape("a"), "made again with history: false: undo restores nothing").toBeDefined();
  });
});

describe("AnnotationDocumentProvider history={false}", () => {
  it("provides a document that keeps no history", () => {
    let doc: AnnotationDocument | null = null;
    function Probe(): null {
      doc = useAnnotationDocumentContext();
      return null;
    }
    act(() => {
      root.render(
        <AnnotationDocumentProvider history={false}>
          <Probe />
        </AnnotationDocumentProvider>,
      );
    });
    act(() => {
      doc!.transact("Add", (b) => b.add(1, rect("a")));
    });
    expect(doc!.historyState().canUndo, "provider history: false keeps no history").toBe(false);
  });
});

describe("the controller facade on a document with history: false", () => {
  it("undo, redo, canUndo and canRedo answer as an empty history and historyChange never fires", () => {
    const doc = render({ history: false });
    const controller = new PageAnnotationController({
      pageWidth: 200,
      pageHeight: 100,
      document: doc,
      pageId: 1,
      initialShapes: [rect("a")],
    });
    controller.attach(fakeCanvas());
    const historyChange = vi.fn();
    controller.on("historyChange", historyChange);
    act(() => {
      doc.transact("Add", (b) => b.add(1, rect("b", 50, 50)));
      controller.setShapes([rect("a"), rect("c", 80, 20)]);
    });
    const shapes = JSON.stringify(doc.getAllShapes());
    expect(controller.undo(), "controller history: false: undo answers as an empty history").toBe(false);
    expect(controller.redo(), "controller history: false: redo answers as an empty history").toBe(false);
    expect(controller.canUndo(), "controller history: false: canUndo false").toBe(false);
    expect(controller.canRedo(), "controller history: false: canRedo false").toBe(false);
    expect(JSON.stringify(doc.getAllShapes()), "controller history: false: nothing restored").toBe(shapes);
    expect(historyChange, "controller history: false: historyChange never fires").not.toHaveBeenCalled();
    controller.detach();
  });
});
