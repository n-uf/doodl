// @vitest-environment jsdom
/**
 * `history: false` and the keys (i1283): the undo and redo keys reach the host.
 *
 * For every spelling the driver knows (Ctrl and Cmd; Z, Shift+Z and Y) and
 * wherever its listener hears a key (the root focused, a page, nothing focused
 * after a press inside, and anywhere with `keyTarget: "window"`), a document
 * made with `history: false` leaves the key alone: not default-prevented, not
 * stopped (a host listener on an ancestor and on the window both hear it), and
 * nothing in the document changes. Every other key and gesture does exactly
 * what it does with a history. Without the option the keys are today's.
 */

import { afterEach, describe, expect, it } from "vitest";
import { click, drag, installCanvasStubs, key } from "../../__tests__/doodl-harness";
import { KeyboardDriver, type KeyboardDriverOptions } from "../../drivers/keyboard-driver";
import { createPageView, type PageView } from "../../page-view";
import type { RectShape } from "../../shapes/rect/types";
import { createAnnotationDocument, type AnnotationDocument } from "../annotation-document";
import { bindDocumentInput, type DocumentInputOptions } from "../input-binder";
import type { AnnotationDocumentOptions, DocumentEventName, DocumentEvents } from "../types";

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

function rect(id: string, x: number, y: number, w = 30, h = 30): RectShape {
  return { id, type: "rect", x, y, width: w, height: h, style: STYLE };
}

interface Mounted {
  doc: AnnotationDocument;
  host: HTMLDivElement;
  root: HTMLDivElement;
  c1: HTMLCanvasElement;
  c2: HTMLCanvasElement;
  /** What the host's own listeners heard: on the ancestor and on the window, with `defaultPrevented` as they saw it. */
  heard: { where: "ancestor" | "window"; key: string; prevented: boolean }[];
  destroy: () => void;
}

const mounted: Mounted[] = [];

/** A host element around a root with two pages, the binder on the root, and the host's own key listeners. */
function mount(history: AnnotationDocumentOptions["history"], options: DocumentInputOptions = {}): Mounted {
  installCanvasStubs();
  const host = document.createElement("div");
  const root = document.createElement("div");
  const c1 = document.createElement("canvas");
  const c2 = document.createElement("canvas");
  for (const c of [c1, c2]) {
    c.width = 200;
    c.height = 100;
  }
  root.append(c1, c2);
  host.append(root);
  document.body.appendChild(host);
  const doc = createAnnotationDocument({
    pages: [
      { id: 1, width: 200, height: 100 },
      { id: 2, width: 200, height: 100 },
    ],
    ...(history === undefined ? {} : { history }),
  });
  const views: PageView[] = [createPageView(doc, 1, c1), createPageView(doc, 2, c2)];
  const unbind = bindDocumentInput(doc, root, options);
  const heard: Mounted["heard"] = [];
  // the host's listeners, added after the binder: one on an ancestor, one on the window (bubble phase, last)
  const onAncestor = (e: Event): void => {
    const k = e as KeyboardEvent;
    heard.push({ where: "ancestor", key: k.key, prevented: k.defaultPrevented });
  };
  const onWindow = (e: Event): void => {
    const k = e as KeyboardEvent;
    heard.push({ where: "window", key: k.key, prevented: k.defaultPrevented });
  };
  host.addEventListener("keydown", onAncestor);
  window.addEventListener("keydown", onWindow);
  const m: Mounted = {
    doc,
    host,
    root,
    c1,
    c2,
    heard,
    destroy: () => {
      unbind();
      for (const v of views) v.destroy();
      host.removeEventListener("keydown", onAncestor);
      window.removeEventListener("keydown", onWindow);
      host.remove();
    },
  };
  mounted.push(m);
  return m;
}

afterEach(() => {
  for (const m of mounted.splice(0)) m.destroy();
});

/** Every spelling of undo and redo the driver knows. */
const SPELLINGS: { name: string; key: string; init: { ctrl?: boolean; meta?: boolean; shift?: boolean } }[] = [
  { name: "Ctrl+Z", key: "z", init: { ctrl: true } },
  { name: "Cmd+Z", key: "z", init: { meta: true } },
  { name: "Ctrl+Shift+Z", key: "Z", init: { ctrl: true, shift: true } },
  { name: "Cmd+Shift+Z", key: "Z", init: { meta: true, shift: true } },
  { name: "Ctrl+Y", key: "y", init: { ctrl: true } },
  { name: "Cmd+Y", key: "y", init: { meta: true } },
];

/** Gives the document marks, a selection and (with a history) something to undo and redo. */
function prepare(m: Mounted): void {
  m.doc.setTool("rect");
  drag(m.c1, [10, 10], [40, 40]);
  drag(m.c2, [20, 20], [60, 50]);
  m.doc.transact("Add", (b) => b.add(1, rect("x", 100, 50)));
  m.doc.setTool("select");
  click(m.c1, 110, 60); // selects "x" and puts focus in the root
}

/** Where a key can be pressed so the binder hears it. */
const PLACES: { name: string; options: DocumentInputOptions; target: (m: Mounted) => EventTarget }[] = [
  {
    name: "on the focused root",
    options: {},
    target: (m) => {
      m.root.focus();
      return m.root;
    },
  },
  { name: "on a page", options: {}, target: (m) => m.c2 },
  {
    name: "with nothing focused after a press inside",
    options: {},
    target: (m) => {
      m.root.blur();
      return document.body;
    },
  },
  {
    name: "outside the root, with keyTarget window",
    options: { keyTarget: "window" },
    target: (m) => {
      const elsewhere = document.createElement("div");
      document.body.appendChild(elsewhere);
      return elsewhere;
    },
  },
];

describe("history: false — the undo and redo keys reach the host", () => {
  for (const place of PLACES) {
    for (const s of SPELLINGS) {
      it(`${s.name} ${place.name}: not prevented, not stopped, nothing changes`, () => {
        const m = mount(false, place.options);
        prepare(m);
        const shapes = JSON.stringify(m.doc.getAllShapes());
        const selection = m.doc.getSelection().ids;
        const changes: unknown[] = [];
        m.doc.on("change", (e) => changes.push(e));
        const target = place.target(m);
        m.heard.length = 0;

        const event = key(target, s.key, s.init);

        expect(event.defaultPrevented, `${s.name} ${place.name}: the key is not prevented`).toBe(false);
        if (target !== document.body && m.host.contains(target as Node)) {
          expect(
            m.heard.some((h) => h.where === "ancestor"),
            `${s.name} ${place.name}: the key is not stopped (the host's ancestor hears it)`
          ).toBe(true);
        }
        expect(
          m.heard.filter((h) => h.where === "window"),
          `${s.name} ${place.name}: the key is not stopped (the host's window listener hears it, unprevented)`
        ).toEqual([{ where: "window", key: s.key, prevented: false }]);
        expect(JSON.stringify(m.doc.getAllShapes()), `${s.name} ${place.name}: the key changes nothing`).toBe(shapes);
        expect(m.doc.getSelection().ids, `${s.name} ${place.name}: the key changes nothing`).toEqual(selection);
        expect(changes, `${s.name} ${place.name}: the key changes nothing`).toEqual([]);
      });
    }
  }
});

describe("without the option — the default keys", () => {
  for (const place of PLACES) {
    it(`Ctrl/Cmd+Z ${place.name} undoes and Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo, prevented, as before`, () => {
      const m = mount(undefined, place.options);
      prepare(m);
      const target = place.target(m);
      expect(m.doc.getShape("x"), "default keys: the mark is there").toBeDefined();
      const undo = key(target, "z", { ctrl: true });
      expect(undo.defaultPrevented, "default keys: undo is prevented").toBe(true);
      expect(m.doc.getShape("x"), "default keys: Ctrl+Z undoes").toBeUndefined();
      const redo = key(target, "Z", { meta: true, shift: true });
      expect(redo.defaultPrevented, "default keys: redo is prevented").toBe(true);
      expect(m.doc.getShape("x"), "default keys: Cmd+Shift+Z redoes").toBeDefined();
      key(target, "z", { meta: true });
      key(target, "y", { ctrl: true });
      expect(m.doc.getShape("x"), "default keys: Ctrl+Y redoes").toBeDefined();
    });
  }
});

describe("the key driver's history option (the part every path shares)", () => {
  function heardBy(options: KeyboardDriverOptions): { commands: string[]; prevented: boolean[] } {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const commands: string[] = [];
    const driver = new KeyboardDriver({ onCommand: (c) => commands.push(c) }, { target, ...options });
    const prevented = SPELLINGS.map((s) => key(target, s.key, s.init).defaultPrevented);
    prevented.push(key(target, "Delete").defaultPrevented);
    driver.destroy();
    target.remove();
    return { commands, prevented };
  }

  it("left out, the undo and redo keys are commands, as before", () => {
    const { commands, prevented } = heardBy({});
    expect(commands, "driver default: undo and redo keys are commands").toEqual([
      "undo",
      "undo",
      "redo",
      "redo",
      "redo",
      "redo",
      "delete",
    ]);
    expect(prevented.every(Boolean), "driver default: undo and redo keys are prevented").toBe(true);
  });

  it("with history: false, no undo or redo command and nothing prevented; Delete stays a command", () => {
    const { commands, prevented } = heardBy({ history: false });
    expect(commands, "driver history: false: only Delete is a command").toEqual(["delete"]);
    expect(prevented, "driver history: false: the undo and redo keys are not prevented").toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });
});

describe("history: false — every other key and gesture does what it does with a history", () => {
  const EVENTS: DocumentEventName[] = [
    "shapesChange",
    "change",
    "selectionChange",
    "toolChange",
    "activePageChange",
    "gestureChange",
  ];

  /** Gestures and keys other than undo and redo, the same on both documents; the log of what they did. */
  function play(history: AnnotationDocumentOptions["history"]) {
    const m = mount(history);
    const log: unknown[] = [];
    for (const name of EVENTS) {
      m.doc.on(name, ((...args: unknown[]) => log.push([name, ...args])) as DocumentEvents[typeof name]);
    }
    const prevented: boolean[] = [];
    const press = (k: string, init: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}): void => {
      prevented.push(key(m.root, k, init).defaultPrevented);
    };
    prepare(m);
    press("ArrowRight");
    press("ArrowDown", { shift: true });
    press("a", { ctrl: true });
    press("ArrowLeft");
    press("Escape");
    drag(m.c2, [30, 30], [50, 45]); // a move with the select tool
    press("Delete");
    m.doc.setTool("rect");
    drag(m.c1, [120, 20], [150, 60]);
    m.doc.setTool("polygon");
    click(m.c2, 100, 10);
    click(m.c2, 150, 10);
    press("Escape"); // cancels the polygon gesture
    m.doc.setTool("select");
    click(m.c1, 130, 30);
    press("Backspace");
    press("a", { meta: true });
    press("ArrowUp");
    // a drawn mark's id is made from the clock and a random part: named by first appearance instead
    const names = new Map<string, string>();
    const plain = (json: string): string =>
      json.replace(/shape-\d+-[a-z0-9]+/g, (id) => {
        if (!names.has(id)) names.set(id, `drawn-${names.size}`);
        return names.get(id)!;
      });
    const logged = plain(JSON.stringify(log));
    return {
      shapes: JSON.parse(plain(JSON.stringify(m.doc.getAllShapes()))) as unknown[],
      selection: plain(JSON.stringify(m.doc.getSelection().ids)),
      log: logged,
      prevented,
    };
  }

  it("the marks, the selection, every event and which keys are prevented are the same", () => {
    const kept = play(undefined);
    const off = play(false);
    expect(off.shapes.length, "the sequence leaves marks to compare").toBeGreaterThan(0);
    expect(off.shapes, "another key or a gesture behaves the same under history: false").toEqual(kept.shapes);
    expect(off.selection, "another key or a gesture behaves the same under history: false").toEqual(kept.selection);
    expect(off.log, "another key or a gesture behaves the same under history: false").toBe(kept.log);
    expect(off.prevented, "another key or a gesture behaves the same under history: false").toEqual(kept.prevented);
  });
});
