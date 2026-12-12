// @vitest-environment jsdom
/**
 * bindDocumentInput (engine stage 5): one binding per document, with two page
 * views in one root. Root focus and gap clicks, `outside` and `gapArea`, the keys
 * (views first, then the document command), the scopes, the arbiter's press
 * target, and the Escape table of the ruling (section 3), one test per level.
 * Ported from the page-aware line's `input-binder.test.ts` (9b2a578) on
 * develop's key driver: `scope` for `keyTarget`, no window-wide mode, and a key's
 * default is prevented only when its command acted.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { click, drag, installCanvasStubs, key, pointer } from "../../__tests__/doodl-harness";
import { createPageView, getPageViews, type PageView } from "../../page-view";
import type { DrawShape } from "../../types";
import type { RectShape } from "../../shapes/rect/types";
import { createAnnotationDocument, type AnnotationDocument } from "../annotation-document";
import { bindDocumentInput, type DocumentInputOptions } from "../input-binder";

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

function rect(id: string, x: number, y: number, w = 30, h = 30): RectShape {
  return { id, type: "rect", x, y, width: w, height: h, style: STYLE };
}

function polygon(): DrawShape {
  return {
    id: "poly",
    type: "polygon",
    points: [
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 120, y: 90 },
    ],
    style: { stroke: "#000", strokeWidth: 1, fill: "#0f0", fillOpacity: 0.3 },
  } as unknown as DrawShape;
}

interface Two {
  doc: AnnotationDocument;
  root: HTMLDivElement;
  gap: HTMLDivElement;
  c1: HTMLCanvasElement;
  c2: HTMLCanvasElement;
  v1: PageView;
  v2: PageView;
  unbind: () => void;
}

let t: Two | null = null;
const extra: (() => void)[] = [];

function mountTwo(
  options: DocumentInputOptions = {},
  docOptions: Parameters<typeof createAnnotationDocument>[0] = {}
): Two {
  installCanvasStubs();
  const root = document.createElement("div");
  const gap = document.createElement("div");
  const c1 = document.createElement("canvas");
  const c2 = document.createElement("canvas");
  for (const c of [c1, c2]) {
    c.width = 200;
    c.height = 100;
  }
  root.append(c1, gap, c2);
  document.body.appendChild(root);
  const doc = createAnnotationDocument({
    pages: [
      { id: 1, width: 200, height: 100 },
      { id: 2, width: 200, height: 100 },
    ],
    ...docOptions,
  });
  const v1 = createPageView(doc, 1, c1);
  const v2 = createPageView(doc, 2, c2);
  const unbind = bindDocumentInput(doc, root, options);
  t = { doc, root, gap, c1, c2, v1, v2, unbind };
  return t;
}

afterEach(() => {
  for (const fn of extra.splice(0)) fn();
  if (!t) return;
  t.unbind();
  t.v1.destroy();
  t.v2.destroy();
  t.root.remove();
  t = null;
});

/** Vertex editing of the polygon "poly" on page 1 (select it, double-click it), root focused. */
function enterVertexEditing(m: Two): void {
  m.doc.setPageShapes(1, [polygon()]);
  m.doc.select(["poly"]);
  m.c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
  m.root.focus();
}

describe("bindDocumentInput", () => {
  it("makes the root focusable and focuses it on a press on a page", () => {
    const { root, c1, unbind } = mountTwo();
    expect(root.getAttribute("tabindex")).toBe("0");
    click(c1, 150, 80);
    expect(document.activeElement).toBe(root);
    unbind();
    expect(root.hasAttribute("tabindex")).toBe(false);
    t!.unbind = () => undefined;
  });

  it("keeps a tabindex the host gave the root", () => {
    installCanvasStubs();
    const root = document.createElement("div");
    root.setAttribute("tabindex", "-1");
    document.body.appendChild(root);
    const unbind = bindDocumentInput(createAnnotationDocument(), root);
    unbind();
    expect(root.getAttribute("tabindex")).toBe("-1");
    root.remove();
  });

  it("a press on an element nested in the root focuses the root, even when the page stops it", () => {
    const { root, gap } = mountTwo();
    const inner = document.createElement("span");
    gap.appendChild(inner);
    inner.addEventListener("pointerdown", (e) => e.stopPropagation());
    expect(document.activeElement).toBe(document.body);
    click(inner, 1, 1);
    expect(document.activeElement).toBe(root);
  });

  it("a root scope needs a root", () => {
    expect(() => bindDocumentInput(createAnnotationDocument(), null, { scope: "root" })).toThrow(/root/);
  });

  it("keys with BODY focused reach the document after a press inside the root", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    root.blur();
    expect(document.activeElement).toBe(document.body);
    key(document.body, "Delete");
    expect(doc.getAllShapes()).toHaveLength(0);
    key(document.body, "z", { ctrl: true });
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("keys with BODY focused do not reach the document after a press outside the root", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    click(outside, 1, 1);
    root.blur();
    expect(document.activeElement).toBe(document.body);
    key(document.body, "Delete");
    outside.remove();
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("keys do not reach the document while an input outside the root has focus", () => {
    const { doc, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const input = document.createElement("input");
    document.body.appendChild(input);
    click(input, 1, 1);
    input.focus();
    key(input, "Delete");
    key(document.body, "Delete");
    input.remove();
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("after unbind no key and no press reaches the document", () => {
    const { doc, root, c1, gap, unbind } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    unbind();
    t!.unbind = () => undefined;
    key(root, "Delete");
    expect(doc.getAllShapes()).toHaveLength(1);
    click(gap, 1, 1);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("unbind removes every document and window listener the binding added, and the binding leaves the arbiter", () => {
    installCanvasStubs();
    const root = document.createElement("div");
    document.body.appendChild(root);
    const kinds = new Set(["pointerdown", "pointerup", "pointercancel", "focusin", "keydown", "keyup"]);
    const spies = [document, window].flatMap((target) => [
      { target, add: vi.spyOn(target, "addEventListener"), remove: vi.spyOn(target, "removeEventListener") },
    ]);
    const unbind = bindDocumentInput(createAnnotationDocument(), root);
    unbind();
    for (const { add, remove } of spies) {
      const added = add.mock.calls.filter(([type]) => kinds.has(type));
      expect(added.length).toBeGreaterThan(0);
      for (const [type, fn, options] of added) {
        // the same function, type and capture flag was removed
        const gone = remove.mock.calls.some(
          ([t2, f2, o2]) => t2 === type && f2 === fn && JSON.stringify(o2) === JSON.stringify(options)
        );
        expect(gone, `${String(type)} listener removed`).toBe(true);
      }
    }
    vi.restoreAllMocks();
    root.remove();
  });

  it("a binding that has been unbound no longer silences the others: it left the arbiter", () => {
    const s = mountSurface();
    s.doc.setPageShapes(1, [rect("s", 10, 10)]);
    s.doc.select(["s"]);
    const a = mountTwo();
    a.doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(a.c1, 20, 20); // A is the most recent press: S (in scope of a key on BODY) would be silenced
    a.unbind();
    t!.unbind = () => undefined;
    key(document.body, "Delete");
    expect(s.doc.getAllShapes()).toHaveLength(0);
  });

  describe("keys after a press outside, with the root still focused", () => {
    const OUTSIDE = '[data-part="drawer"]';

    /** Selects "a" (the press focuses the root), then presses a part that cannot take focus. */
    function pressOutside(kind: "part" | "page"): Two {
      const m = mountTwo({ outside: OUTSIDE });
      const target = document.createElement(kind === "part" ? "aside" : "div");
      if (kind === "part") {
        target.setAttribute("data-part", "drawer");
        m.root.appendChild(target);
      } else {
        document.body.appendChild(target);
      }
      m.doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(m.c1, 20, 20);
      expect(document.activeElement).toBe(m.root);
      click(target, 1, 1);
      // a non-focusable target leaves focus where it was
      expect(document.activeElement).toBe(m.root);
      expect(m.doc.getSelection().ids).toEqual(["a"]);
      if (kind === "page") target.remove();
      return m;
    }

    for (const kind of ["part", "page"] as const) {
      const where = kind === "part" ? "in an outside part" : "outside the root";

      it(`Delete does nothing after a press ${where}`, () => {
        const { doc, root } = pressOutside(kind);
        key(root, "Delete");
        expect(doc.getAllShapes()).toHaveLength(1);
      });

      it(`a press inside the root re-enables keys after one ${where}`, () => {
        const { doc, root, c1 } = pressOutside(kind);
        click(c1, 20, 20);
        key(root, "Delete");
        expect(doc.getAllShapes()).toHaveLength(0);
      });

      it(`keyboard focus entering the root re-enables keys after a press ${where}`, () => {
        const { doc, root } = pressOutside(kind);
        root.blur();
        root.focus();
        key(root, "Delete");
        expect(doc.getAllShapes()).toHaveLength(0);
      });
    }

    it("focus moving into a control outside, without a press, keeps keys away after it returns to BODY", () => {
      const { doc, root, c1 } = mountTwo({ outside: OUTSIDE });
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      const input = document.createElement("input");
      document.body.appendChild(input);
      input.focus();
      input.blur();
      expect(document.activeElement).toBe(document.body);
      key(document.body, "Delete");
      input.remove();
      expect(doc.getAllShapes()).toHaveLength(1);
      expect(root.isConnected).toBe(true);
    });
  });

  describe("gapArea", () => {
    const AREA = '[data-part="pages"]';

    function setup(options: DocumentInputOptions): Two & { toolbar: HTMLElement } {
      const m = mountTwo(options);
      m.gap.setAttribute("data-part", "pages");
      const toolbar = document.createElement("div");
      m.root.prepend(toolbar);
      m.doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(m.c1, 20, 20);
      expect(m.doc.getSelection().ids).toEqual(["a"]);
      return { ...m, toolbar };
    }

    it("a press on the toolbar keeps the selection and still focuses the root", () => {
      const { doc, root, toolbar } = setup({ gapArea: AREA });
      (document.activeElement as HTMLElement).blur();
      click(toolbar, 1, 1);
      expect(doc.getSelection().ids).toEqual(["a"]);
      expect(document.activeElement).toBe(root);
    });

    it("a gap press inside the gap area clears the selection", () => {
      const { doc, gap } = setup({ gapArea: AREA });
      click(gap, 1, 1);
      expect(doc.getSelection().ids).toEqual([]);
    });

    it("without gapArea the whole root counts (a toolbar press clears)", () => {
      const { doc, toolbar } = setup({});
      click(toolbar, 1, 1);
      expect(doc.getSelection().ids).toEqual([]);
    });

    it("Shift keeps the selection on a gap press", () => {
      const { doc, gap } = setup({});
      click(gap, 1, 1, { shift: true });
      expect(doc.getSelection().ids).toEqual(["a"]);
    });
  });

  describe("outside", () => {
    const OUTSIDE = '[data-part="drawer"], [data-part="thumbs"]';

    function addPanel(root: HTMLElement): {
      panel: HTMLElement;
      input: HTMLInputElement;
      button: HTMLButtonElement;
      text: HTMLElement;
    } {
      const panel = document.createElement("aside");
      panel.setAttribute("data-part", "drawer");
      const input = document.createElement("input");
      const button = document.createElement("button");
      const text = document.createElement("p");
      panel.append(input, button, text);
      root.appendChild(panel);
      return { panel, input, button, text };
    }

    it("a press in an outside element keeps the selection and does not focus the root", () => {
      const { doc, root, c1 } = mountTwo({ outside: OUTSIDE });
      const { text } = addPanel(root);
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      (document.activeElement as HTMLElement).blur();
      click(text, 1, 1);
      expect(doc.getSelection().ids).toEqual(["a"]);
      expect(document.activeElement).not.toBe(root);
    });

    it("keys with focus in an outside element are ignored, also with BODY focused after a press there", () => {
      const { doc, root, c1 } = mountTwo({ outside: OUTSIDE });
      const { input, button, text } = addPanel(root);
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      key(input, "Delete");
      key(button, "Delete");
      expect(doc.getAllShapes()).toHaveLength(1);
      click(text, 1, 1);
      root.blur();
      key(document.body, "Delete");
      expect(doc.getAllShapes()).toHaveLength(1);
    });

    it("a press in the root but not in an outside element behaves as before", () => {
      const { doc, root, c1, gap } = mountTwo({ outside: OUTSIDE });
      addPanel(root);
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      expect(document.activeElement).toBe(root);
      click(gap, 1, 1);
      expect(doc.getSelection().ids).toEqual([]);
      expect(document.activeElement).toBe(root);
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      key(root, "Delete");
      expect(doc.getAllShapes()).toHaveLength(0);
    });

    it("a match that contains the root does not make the root outside", () => {
      const wrap = document.createElement("div");
      wrap.setAttribute("data-part", "drawer");
      document.body.appendChild(wrap);
      const { doc, root, c1 } = mountTwo({ outside: OUTSIDE });
      wrap.appendChild(root);
      doc.setPageShapes(1, [rect("a", 10, 10)]);
      click(c1, 20, 20);
      expect(document.activeElement).toBe(root);
      key(root, "Delete");
      expect(doc.getAllShapes()).toHaveLength(0);
      wrap.remove();
    });
  });

  it("one selection: a mark on page 2 replaces the one on page 1", () => {
    const { doc, c1, c2 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.setPageShapes(2, [rect("b", 10, 10)]);
    click(c1, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
    click(c2, 20, 20);
    expect(doc.getSelection().ids).toEqual(["b"]);
    expect(doc.activePageId).toBe("2");
  });

  it("empty paper on another page and the gap clear; Shift-click builds across pages", () => {
    const { doc, c1, c2, gap } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.setPageShapes(2, [rect("b", 10, 10)]);
    click(c1, 20, 20);
    click(c2, 150, 80);
    expect(doc.getSelection().ids).toEqual([]);

    click(c1, 20, 20);
    click(c2, 20, 20, { shift: true });
    expect([...doc.getSelection().ids].sort()).toEqual(["a", "b"]);

    click(gap, 1, 1);
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("a press outside the root keeps the selection", () => {
    const { doc, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    click(outside, 1, 1);
    outside.remove();
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("Delete acts only while focus is in the root, and removes across pages in one step", () => {
    const { doc, root, c1, c2 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.setPageShapes(2, [rect("b", 10, 10)]);
    click(c1, 20, 20);
    click(c2, 20, 20, { shift: true });

    key(window, "Delete");
    key(document.body, "Delete");
    expect(doc.getAllShapes()).toHaveLength(2);

    key(root, "Delete");
    expect(doc.getAllShapes()).toHaveLength(0);
    key(root, "z", { ctrl: true });
    expect(doc.getAllShapes()).toHaveLength(2);
    expect([...doc.getSelection().ids].sort()).toEqual(["a", "b"]);
  });

  it("keys in an input inside the root are left alone", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const input = document.createElement("input");
    root.appendChild(input);
    const event = key(input, "Backspace");
    expect(event.defaultPrevented).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("one Ctrl+Z undoes one step, in reverse order across pages", () => {
    const { doc, root, c1, c2 } = mountTwo();
    doc.setTool("rect");
    drag(c1, [10, 10], [40, 40]);
    drag(c2, [10, 10], [40, 40]);
    doc.setTool("select");
    const [p1] = doc.getPageShapes(1);
    click(c1, 20, 20);
    drag(c1, [20, 20], [60, 20]);
    expect(doc.getPageShapes(1)[0]).toMatchObject({ x: 50 });

    key(root, "z", { ctrl: true });
    expect(doc.getPageShapes(1)[0]).toMatchObject({ id: p1!.id, x: 10 });
    expect(doc.getPageShapes(2)).toHaveLength(1);
    key(root, "z", { ctrl: true });
    expect(doc.getPageShapes(2)).toHaveLength(0);
    expect(doc.getPageShapes(1)).toHaveLength(1);
    key(root, "z", { ctrl: true });
    expect(doc.getPageShapes(1)).toHaveLength(0);
  });

  it("a key's default is prevented only when its command acted", () => {
    const { doc, root, c1 } = mountTwo();
    // nothing to undo, nothing selected to delete
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(false);
    expect(key(root, "Delete").defaultPrevented).toBe(false);
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const del = key(root, "Delete");
    expect(del.defaultPrevented).toBe(true);
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(true);
  });

  it("a read-only document leaves Delete to the page", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    doc.setReadOnly(true);
    expect(key(root, "Delete").defaultPrevented).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("Delete is offered to the views first, then runs the document command", () => {
    const { doc, root, c1, v1, v2 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const order: string[] = [];
    vi.spyOn(v1, "handleKey").mockImplementation(() => (order.push("view 1"), false));
    vi.spyOn(v2, "handleKey").mockImplementation(() => (order.push("view 2"), false));
    const command = doc.command.bind(doc);
    vi.spyOn(doc, "command").mockImplementation((c) => (order.push(`doc ${String(c)}`), command(c)));
    key(root, "Delete");
    // only the views of the active page (page 1, where the press was) are asked
    expect(order).toEqual(["view 1", "doc delete"]);
  });

  it("a view that uses Delete (a polygon vertex) keeps the document command from running", () => {
    const { doc, root, v1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.select(["a"]);
    root.focus();
    vi.spyOn(v1, "handleKey").mockReturnValue(true);
    const event = key(root, "Delete");
    expect(event.defaultPrevented).toBe(true);
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("history: false leaves the undo and redo keys to the host (no command, not prevented)", () => {
    const { doc, root, c1 } = mountTwo({}, { history: false });
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    key(root, "Delete");
    expect(doc.getAllShapes()).toHaveLength(0);
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(false);
    expect(key(root, "y", { ctrl: true }).defaultPrevented).toBe(false);
    expect(key(root, "Z", { ctrl: true, shift: true }).defaultPrevented).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(0);
  });

  it("never stops a key's propagation", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    key(root, "Delete");
    document.removeEventListener("keydown", heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("views register with the document and leave on destroy", () => {
    const { doc, v1 } = mountTwo();
    expect(getPageViews(doc)).toHaveLength(2);
    v1.destroy();
    expect(getPageViews(doc)).toHaveLength(1);
    expect(doc.viewCount(1)).toBe(0);
  });

  it("a draw that runs onto page 2 is clamped to page 1", () => {
    const { doc, c1 } = mountTwo();
    doc.setTool("rect");
    // page 2 sits below page 1; the pointer leaves page 1 at its bottom edge
    drag(c1, [10, 50], [60, 260]);
    expect(doc.getPageShapes(1)[0]).toMatchObject({ y: 50, height: 50 });
    expect(doc.getPageShapes(2)).toHaveLength(0);
  });

  it("a press on page 2 finishes an open polygon on page 1 (3+ points)", () => {
    const { doc, c1, c2 } = mountTwo();
    doc.setTool("polygon");
    click(c1, 10, 10);
    pointer(c1, "move", 80, 10);
    click(c1, 80, 10);
    pointer(c1, "move", 80, 80);
    click(c1, 80, 80);
    pointer(c2, "down", 20, 20);
    expect(doc.getPageShapes(1)).toHaveLength(1);
    expect(doc.gesture?.pageId).toBe("2");
    pointer(c2, "up", 20, 20);
  });
});

describe("extended keys", () => {
  it("are on in the root scope: Ctrl+A selects the active page's marks; arrows nudge only with a selection", () => {
    const { doc, root, c2 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.setPageShapes(2, [rect("b", 10, 10), rect("c", 100, 10)]);
    click(c2, 150, 80);
    const arrowIdle = key(root, "ArrowDown");
    expect(arrowIdle.defaultPrevented).toBe(false);

    const all = key(root, "a", { ctrl: true });
    expect(all.defaultPrevented).toBe(true);
    expect([...doc.getSelection().ids].sort()).toEqual(["b", "c"]);

    const arrow = key(root, "ArrowRight", { shift: true });
    expect(arrow.defaultPrevented).toBe(true);
    expect(doc.getShape("b")).toMatchObject({ x: 20 });
    expect(doc.getShape("a")).toMatchObject({ x: 10 });
  });

  it("extendedKeys: false turns them off in the root scope", () => {
    const { doc, root, c2 } = mountTwo({ extendedKeys: false });
    doc.setPageShapes(2, [rect("b", 10, 10)]);
    click(c2, 150, 80);
    expect(key(root, "a", { ctrl: true }).defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual([]);
  });
});

const closedRoots = new WeakMap<Element, ShadowRoot>();
class ClosedBoard extends HTMLElement {
  constructor() {
    super();
    closedRoots.set(this, this.attachShadow({ mode: "closed" }));
  }
}
customElements.define("closed-board-s5", ClosedBoard);

/**
 * A one-page document bound with no root (the surface scope), the way the facade binds it:
 * `surface` is its canvas, which sits in `container` (a `div`, or a closed shadow host).
 * `withSurface: false` leaves the option out (the scope is then each view's canvas).
 */
function mountSurface(
  options: DocumentInputOptions = {},
  { withSurface = true, closedHost = false } = {}
): {
  doc: AnnotationDocument;
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  other: HTMLButtonElement;
  view: PageView;
} {
  installCanvasStubs();
  const container = document.createElement(closedHost ? "closed-board-s5" : "div");
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  if (closedHost) {
    container.tabIndex = 0;
    closedRoots.get(container)!.appendChild(canvas);
  } else {
    container.appendChild(canvas);
  }
  const other = document.createElement("button");
  document.body.append(container, other);
  const doc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
  const view = createPageView(doc, 1, canvas);
  const unbind = bindDocumentInput(doc, null, withSurface ? { surface: canvas, ...options } : options);
  extra.push(() => {
    unbind();
    view.destroy();
    container.remove();
    other.remove();
  });
  return { doc, container, canvas, other, view };
}

describe("scope", () => {
  it("with no root the scope is the surface: develop's rule on the canvases of the document", () => {
    const { doc, container, canvas, other } = mountSurface();
    doc.setPageShapes(1, [rect("a", 10, 10), rect("b", 100, 10)]);
    doc.select(["a"]);
    // a key aimed at a site's own button is not ours
    expect(key(other, "Delete").defaultPrevented).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(2);
    // the canvas, its container and the page itself are
    expect(key(canvas, "Delete").defaultPrevented).toBe(true);
    expect(doc.getAllShapes()).toHaveLength(1);
    doc.select(["b"]);
    key(container, "Delete");
    expect(doc.getAllShapes()).toHaveLength(0);
    key(document.body, "z", { ctrl: true });
    expect(doc.getAllShapes()).toHaveLength(1);
    // the window is the page itself too: the second undo
    key(window, "z", { ctrl: true });
    expect(doc.getAllShapes()).toHaveLength(2);
  });

  it("a surface binding sets no tabindex and takes no focus on a press", () => {
    installCanvasStubs();
    const root = document.createElement("div");
    document.body.appendChild(root);
    const doc = createAnnotationDocument();
    const unbind = bindDocumentInput(doc, root, { scope: "surface" });
    click(root, 1, 1);
    expect(root.hasAttribute("tabindex")).toBe(false);
    expect(document.activeElement).not.toBe(root);
    unbind();
    root.remove();
  });

  it("extended keys are off in the surface scope, on when asked", () => {
    const off = mountSurface();
    off.doc.setPageShapes(1, [rect("a", 10, 10)]);
    expect(key(off.canvas, "a", { ctrl: true }).defaultPrevented).toBe(false);
    expect(off.doc.getSelection().ids).toEqual([]);
    const on = mountSurface({ extendedKeys: true });
    on.doc.setPageShapes(1, [rect("a", 10, 10)]);
    expect(key(on.canvas, "a", { ctrl: true }).defaultPrevented).toBe(true);
    expect(on.doc.getSelection().ids).toEqual(["a"]);
  });

  it("without the surface option the scope is each view's canvas (develop's rule)", () => {
    const { doc, canvas, other } = mountSurface({}, { withSurface: false });
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.select(["a"]);
    expect(key(other, "Delete").defaultPrevented).toBe(false);
    expect(key(canvas, "Delete").defaultPrevented).toBe(true);
    expect(doc.getAllShapes()).toHaveLength(0);
  });

  it("a no-root binding on a canvas in a closed shadow host acts on keys aimed at the host (develop's rule)", () => {
    const { doc, container, other } = mountSurface({}, { closedHost: true });
    doc.setPageShapes(1, [rect("a", 10, 10), rect("b", 100, 10)]);
    doc.select(["a"]);
    // the key reaches the window retargeted to the host: it is the drawing's own, not a hidden field
    expect(key(container, "Delete").defaultPrevented).toBe(true);
    expect(doc.getAllShapes()).toHaveLength(1);
    // another closed host, not holding the canvas, is still a hidden field
    const stranger = document.createElement("closed-board-s5");
    document.body.appendChild(stranger);
    doc.select(["b"]);
    expect(key(stranger, "Delete").defaultPrevented).toBe(false);
    stranger.remove();
    expect(key(other, "Delete").defaultPrevented).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("two no-root bindings: after a press on A's canvas only A acts on a key aimed at the page", () => {
    const a = mountSurface();
    const b = mountSurface();
    a.doc.setPageShapes(1, [rect("a", 10, 10)]);
    b.doc.setPageShapes(1, [rect("b", 10, 10)]);
    b.doc.select(["b"]);
    click(a.canvas, 20, 20); // selects "a" on A, and is the most recent press
    expect(a.doc.getSelection().ids).toEqual(["a"]);
    key(document.body, "Delete");
    expect(a.doc.getAllShapes()).toHaveLength(0);
    expect(b.doc.getAllShapes()).toHaveLength(1);
    // a press on B's canvas makes B the most recent: now B acts alone
    click(b.canvas, 20, 20);
    a.doc.setPageShapes(1, [rect("a", 10, 10)]);
    a.doc.select(["a"]);
    key(document.body, "Delete");
    expect(b.doc.getAllShapes()).toHaveLength(0);
    expect(a.doc.getAllShapes()).toHaveLength(1);
  });

  it("the binding passes the root as its press target: after a press, the pressed binding alone acts on a key in both scopes", () => {
    // A (root scope) and S (surface scope, with its root): a key aimed at BODY is in scope of both.
    const a = mountTwo();
    a.doc.setPageShapes(1, [rect("a", 10, 10)]);
    const sRoot = document.createElement("div");
    const sCanvas = document.createElement("canvas");
    sCanvas.width = 200;
    sCanvas.height = 100;
    sRoot.appendChild(sCanvas);
    document.body.appendChild(sRoot);
    const sDoc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
    const sView = createPageView(sDoc, 1, sCanvas);
    sDoc.setPageShapes(1, [rect("s", 10, 10)]);
    const sUnbind = bindDocumentInput(sDoc, sRoot, { scope: "surface" });
    extra.push(() => {
      sUnbind();
      sView.destroy();
      sRoot.remove();
    });

    // press on A's page: A is the most recent press
    click(a.c1, 20, 20);
    a.root.blur();
    sDoc.select(["s"]);
    key(document.body, "Delete");
    expect(a.doc.getAllShapes()).toHaveLength(0);
    expect(sDoc.getAllShapes()).toHaveLength(1);

    // press on S's page: S is now the most recent (A's keys are away after a press outside its root anyway)
    a.doc.setPageShapes(1, [rect("a", 10, 10)]);
    a.doc.select(["a"]);
    click(sCanvas, 20, 20);
    key(document.body, "Delete");
    expect(sDoc.getAllShapes()).toHaveLength(0);
    expect(a.doc.getAllShapes()).toHaveLength(1);
  });
});

describe("Escape", () => {
  // Level 1: focus in an editable field. Nothing; the key belongs to the field.
  it("level 1: in an editable field Escape does nothing, even with a gesture running or a selection", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const input = document.createElement("input");
    root.appendChild(input);
    expect(key(input, "Escape").defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);

    // a drag of the mark is running: the field still owns the key
    pointer(c1, "down", 20, 20);
    pointer(c1, "move", 40, 20);
    expect(doc.gesture?.kind).toBe("move");
    expect(key(input, "Escape").defaultPrevented).toBe(false);
    expect(doc.gesture?.kind).toBe("move");
    pointer(c1, "up", 40, 20);
  });

  // Level 2: a gesture or preview runs. Cancelled wherever focus is; shapes go back, no step; prevented.
  it("level 2: Escape cancels a drag wherever focus is, puts the shapes back and makes no step", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    pointer(c1, "down", 20, 20);
    pointer(c1, "move", 40, 20);
    expect(doc.gesture?.kind).toBe("move");
    // focus is on a control outside the root (a toolbar button the user just used)
    const outsideButton = document.createElement("button");
    document.body.appendChild(outsideButton);
    outsideButton.focus();
    const event = key(outsideButton, "Escape");
    outsideButton.remove();
    expect(event.defaultPrevented).toBe(true);
    expect(doc.gesture).toBeNull();
    expect(doc.getSelection().ids).toEqual(["a"]);
    pointer(c1, "up", 40, 20);
    expect(doc.getShape("a")).toMatchObject({ x: 10 });
    expect(doc.canUndo()).toBe(false);
    // nothing runs now: the next Escape is level 4 (the selection of a root scope)
    expect(root.isConnected).toBe(true);
  });

  it("level 2: Escape cancels a draw under way and a polygon under way, and prevents the default", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setTool("rect");
    pointer(c1, "down", 10, 10);
    pointer(c1, "move", 60, 60);
    expect(doc.gesture?.kind).toBe("draw");
    expect(key(root, "Escape").defaultPrevented).toBe(true);
    expect(doc.gesture).toBeNull();
    pointer(c1, "up", 60, 60);
    expect(doc.getAllShapes()).toHaveLength(0);

    doc.setTool("polygon");
    click(c1, 10, 10);
    pointer(c1, "move", 80, 10);
    click(c1, 80, 10);
    expect(doc.gesture?.multiClick).toBe(true);
    expect(key(root, "Escape").defaultPrevented).toBe(true);
    expect(doc.gesture).toBeNull();
    expect(doc.getAllShapes()).toHaveLength(0);
  });

  it("level 2: Escape cancels a text-selection drag (its preview) and prevents the default", () => {
    const { doc, root, c1, v1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    v1.setTextSelectionPreview([{ x: 0, y: 0, width: 50, height: 10 }]);
    expect(v1.isBusy()).toBe(true);
    expect(key(root, "Escape").defaultPrevented).toBe(true);
    expect(v1.isBusy()).toBe(false);
    // the selection is kept: the key was spent on the preview
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("level 2 comes before level 3: Escape in a vertex drag cancels the drag (the view's cancel()), the polygon goes back", () => {
    const m = mountTwo();
    enterVertexEditing(m);
    const cancel = vi.spyOn(m.v1, "cancel");
    pointer(m.c1, "down", 120, 20); // on the second vertex
    pointer(m.c1, "move", 130, 25);
    expect(m.doc.gesture?.kind).toBe("vertex");
    const event = key(m.root, "Escape");
    expect(event.defaultPrevented).toBe(true);
    expect(cancel).toHaveBeenCalled();
    expect(m.doc.gesture).toBeNull();
    // the pointer lifting later changes nothing: the drag is over, not "until mouseup"
    pointer(m.c1, "move", 150, 40);
    pointer(m.c1, "up", 150, 40);
    const poly = m.doc.getPageShapes(1)[0] as unknown as { points: { x: number; y: number }[] };
    expect(poly.points[1]).toEqual({ x: 120, y: 20 });
    expect(m.doc.canUndo()).toBe(false);
    expect(m.doc.getSelection().ids).toEqual(["poly"]);
  });

  // Level 3: a view-local mode is open. It is left; prevented; the selection is kept.
  it("level 3: Escape leaves vertex editing, prevents the default and keeps the selection", () => {
    const m = mountTwo();
    enterVertexEditing(m);
    const event = key(m.root, "Escape");
    expect(event.defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual(["poly"]);
    // the mode is over: the next Escape is level 4 and clears the selection
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual([]);
  });

  it("level 2 cancels only the busy views; a Shift-press on another page has already ended page 2's vertex editing", () => {
    const m = mountTwo();
    m.doc.setPageShapes(1, [rect("a", 10, 10)]);
    m.doc.setPageShapes(2, [polygon()]);
    // page 2 is in vertex editing
    m.doc.select(["poly"]);
    m.c2.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    // page 1: a Shift-press adds the mark to the selection. The polygon stays selected, but page 1
    // is the active page now, so page 2's vertex editing is over (page-aware review of stage 5,
    // item 1); the next press drags the mark
    click(m.c1, 20, 20, { shift: true });
    expect([...m.doc.getSelection().ids].sort()).toEqual(["a", "poly"]);
    expect(m.doc.activePageId).toBe("1");
    pointer(m.c1, "down", 20, 20);
    pointer(m.c1, "move", 40, 20);
    expect(m.doc.gesture?.kind).toBe("move");
    const cancel2 = vi.spyOn(m.v2, "cancel");
    const cancel1 = vi.spyOn(m.v1, "cancel");
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(cancel1).toHaveBeenCalled();
    expect(cancel2).not.toHaveBeenCalled();
    expect(m.doc.gesture).toBeNull();
    pointer(m.c1, "up", 40, 20);
    // nothing runs and no view holds a mode: Escape clears the selection (level 4)
    expect([...m.doc.getSelection().ids].sort()).toEqual(["a", "poly"]);
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual([]);
  });

  it("keys are offered only to the views of the active page; leaving the page ends its vertex editing", () => {
    // (no clearing on Escape here, or the first key would clear the selection)
    const m = mountTwo({ escapeClearsSelection: false });
    m.doc.setPageShapes(1, [polygon()]);
    m.doc.select(["poly"]);
    m.c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    m.root.focus();
    const view1 = vi.spyOn(m.v1, "handleKey");
    m.doc.setActivePage(2);
    key(m.root, "Escape");
    expect(view1).not.toHaveBeenCalled();
    // back on page 1 the mode is not there to come back to: Escape finds nothing to leave
    m.doc.setActivePage(1);
    expect(key(m.root, "Escape").defaultPrevented).toBe(false);
    expect(view1).toHaveBeenCalledWith("Escape", expect.anything());
    expect(m.doc.getSelection().ids).toEqual(["poly"]);
  });

  it("Delete after the active page moved away and back removes the whole polygon: no mode is left to take a vertex", () => {
    const m = mountTwo();
    m.doc.setPageShapes(1, [polygon()]);
    m.doc.select(["poly"]);
    m.c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    m.root.focus();
    m.c1.dispatchEvent(new MouseEvent("mousemove", { clientX: 20, clientY: 20, bubbles: true })); // over a vertex
    m.doc.setActivePage(2);
    m.doc.setActivePage(1);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(m.doc.getPageShapes(1)).toHaveLength(0);
  });

  it("Delete in vertex editing with no hovered vertex falls back to deleting the selection", () => {
    const m = mountTwo();
    enterVertexEditing(m);
    expect(m.v1.handleKey("Delete", { shift: false, ctrl: false, alt: false })).toBe(false);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(m.doc.getAllShapes()).toHaveLength(0);
  });

  // The hub's ruling (stage 5 follow-ups): a held Delete (`event.repeat`) takes vertices and never falls back
  // to deleting the whole polygon; a single press with no vertex to take keeps the fallback (test above).
  it("a held Delete in vertex editing takes the hovered vertex and then does nothing: the repeats never delete the polygon", () => {
    const m = mountTwo();
    m.doc.setPageShapes(1, [
      {
        ...polygon(),
        points: [
          { x: 20, y: 20 },
          { x: 120, y: 20 },
          { x: 120, y: 90 },
          { x: 20, y: 90 },
        ],
      } as unknown as DrawShape,
    ]);
    m.doc.select(["poly"]);
    m.c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
    m.root.focus();
    m.c1.dispatchEvent(new MouseEvent("mousemove", { clientX: 120, clientY: 90, bubbles: true })); // over a vertex
    const hold = (repeat: boolean): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true, repeat });
      m.root.dispatchEvent(event);
      return event;
    };
    const pointsOf = (): number =>
      (m.doc.getPageShapes(1)[0] as unknown as { points: unknown[] }).points.length;
    expect(hold(false).defaultPrevented).toBe(true);
    expect(pointsOf()).toBe(3);
    for (let i = 0; i < 5; i++) {
      // used up by the view: the default is prevented (Backspace would otherwise navigate), nothing changes
      expect(hold(true).defaultPrevented).toBe(true);
    }
    expect(m.doc.getPageShapes(1)).toHaveLength(1);
    expect(pointsOf()).toBe(3);
    // one step: the vertex. The key released and pressed again, with no vertex under the pointer: the document's delete
    expect(m.doc.undo()).toBe(true);
    expect(pointsOf()).toBe(4);
    expect(m.doc.canUndo()).toBe(false);
    m.doc.redo();
    // the redo changed the points under a pointer that did not move: the next Delete is used up ...
    expect(hold(false).defaultPrevented).toBe(true);
    expect(m.doc.getPageShapes(1)).toHaveLength(1);
    // ... until the pointer moves; then a single Delete with no vertex under it is the document's
    m.c1.dispatchEvent(new MouseEvent("mousemove", { clientX: 70, clientY: 55, bubbles: true }));
    expect(hold(false).defaultPrevented).toBe(true);
    expect(m.doc.getPageShapes(1)).toHaveLength(0);
  });

  // Round 3: the guard of a still pointer goes up on every change of the edited polygon's points, whatever the
  // origin (a nudge is the person's own), and an undo's own selection change does not clear it.
  describe("the guard of a still pointer", () => {
    function editing(): Two {
      const m = mountTwo();
      m.doc.setPageShapes(1, [
        {
          id: "poly",
          type: "polygon",
          style: { stroke: "#000", strokeWidth: 1, fill: "#0f0", fillOpacity: 0.3 },
          points: [
            { x: 20, y: 20 },
            { x: 120, y: 20 },
            { x: 120, y: 90 },
            { x: 20, y: 90 },
          ],
        } as unknown as DrawShape,
        rect("r", 150, 10, 20, 20),
      ]);
      m.doc.select(["poly"]);
      m.c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
      m.root.focus();
      return m;
    }
    const hoverAt = (m: Two, x: number, y: number): void => {
      m.c1.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
    };
    const del = (m: Two): KeyboardEvent => key(m.root, "Delete");
    const pointsOf = (m: Two): number =>
      (m.doc.getPageShapes(1).find((s) => s.id === "poly") as unknown as { points: unknown[] }).points.length;

    it("a nudge under a still pointer: the next Delete takes no vertex, and not the polygon", () => {
      const m = editing();
      hoverAt(m, 20, 20); // on a vertex
      for (let i = 0; i < 3; i++) expect(key(m.root, "ArrowRight", { shift: true }).defaultPrevented).toBe(true);
      expect((m.doc.getPageShapes(1)[0] as unknown as { points: { x: number }[] }).points[0]?.x).toBeGreaterThan(20);
      expect(del(m).defaultPrevented).toBe(true);
      expect(pointsOf(m)).toBe(4);
      expect(del(m).defaultPrevented).toBe(true);
      expect(m.doc.getPageShapes(1)).toHaveLength(2);
      hoverAt(m, 60, 55); // the pointer moves: today's rule (the document's delete)
      expect(del(m).defaultPrevented).toBe(true);
      expect(m.doc.getPageShapes(1).map((s) => s.id)).toEqual(["r"]);
    });

    it("edge click, the selection grows with no pointer move, undo, Delete: nothing is removed", async () => {
      const m = editing();
      hoverAt(m, 70, 20);
      pointer(m.c1, "down", 70, 20);
      pointer(m.c1, "up", 70, 20);
      expect(pointsOf(m)).toBe(5);
      await Promise.resolve();
      expect(key(m.root, "a", { ctrl: true }).defaultPrevented).toBe(true);
      await Promise.resolve();
      expect([...m.doc.getSelection().ids].sort()).toEqual(["poly", "r"]);
      expect(m.doc.undo()).toBe(true); // the edge click
      expect(pointsOf(m)).toBe(4);
      expect(del(m).defaultPrevented).toBe(true);
      expect(m.doc.getPageShapes(1)).toHaveLength(2);
      expect(pointsOf(m)).toBe(4);
    });

    it("a selection change by the person after the points changed ends the guard", async () => {
      const m = editing();
      hoverAt(m, 70, 20);
      pointer(m.c1, "down", 70, 20);
      pointer(m.c1, "up", 70, 20);
      expect(m.doc.undo()).toBe(true);
      await Promise.resolve();
      expect(del(m).defaultPrevented).toBe(true);
      expect(pointsOf(m)).toBe(4);
      key(m.root, "a", { ctrl: true }); // the person selects both marks
      expect(del(m).defaultPrevented).toBe(true);
      // vertex editing stays on the polygon (it is still selected); a Delete with no vertex under the pointer is the
      // document's again: both selected marks go
      expect(m.doc.getPageShapes(1)).toHaveLength(0);
    });
  });

  it("a repeated Delete outside vertex editing is the document's, as before", () => {
    const m = mountTwo();
    m.doc.setPageShapes(1, [rect("a", 10, 10), rect("b", 100, 10)]);
    m.doc.select(["a"]);
    m.root.focus();
    const event = new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true, repeat: true });
    m.root.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(m.doc.getPageShapes(1).map((s) => s.id)).toEqual(["b"]);
  });

  // Level 4: nothing runs; selection not empty; root scope, key aimed inside the root. Cleared; prevented.
  it("level 4: with nothing running, a root scope clears the selection and prevents the default", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(key(root, "Escape").defaultPrevented).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("level 4: with focus inside an open shadow root within the root, the key's target is the host the root contains", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    const host = document.createElement("div");
    const inner = document.createElement("span");
    inner.tabIndex = 0;
    host.attachShadow({ mode: "open" }).appendChild(inner);
    root.appendChild(host);
    inner.focus();
    const send = (name: string): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", { key: name, bubbles: true, composed: true, cancelable: true });
      inner.dispatchEvent(event);
      return event;
    };
    // Delete and Escape agree on where the key is aimed
    expect(send("Escape").defaultPrevented).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
    click(c1, 20, 20);
    inner.focus();
    expect(send("Delete").defaultPrevented).toBe(true);
    expect(doc.getAllShapes()).toHaveLength(0);
  });

  it("level 4: not when the key is the body fallback (focus nowhere, the last press was inside the root)", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    root.blur();
    expect(document.activeElement).toBe(document.body);
    expect(key(document.body, "Escape").defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("level 4: not after a press outside the root, nor aimed at an outside part", () => {
    const { doc, root, c1 } = mountTwo({ outside: '[data-part="drawer"]' });
    const panel = document.createElement("aside");
    panel.setAttribute("data-part", "drawer");
    const button = document.createElement("button");
    panel.appendChild(button);
    root.appendChild(panel);
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    button.focus();
    expect(key(button, "Escape").defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("level 4: escapeClearsSelection: false keeps the selection in a root scope", () => {
    const { doc, root, c1 } = mountTwo({ escapeClearsSelection: false });
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    expect(key(root, "Escape").defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  // Level 5: the surface scope. Nothing: Escape never clears the selection; untouched.
  it("level 5: in the surface scope Escape never clears the selection and is left to the page", () => {
    const { doc, canvas, container } = mountSurface();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.select(["a"]);
    expect(key(canvas, "Escape").defaultPrevented).toBe(false);
    expect(key(container, "Escape").defaultPrevented).toBe(false);
    expect(key(document.body, "Escape").defaultPrevented).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("level 5: escapeClearsSelection: true makes the surface scope clear it", () => {
    const { doc, canvas } = mountSurface({ escapeClearsSelection: true });
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    doc.select(["a"]);
    expect(key(canvas, "Escape").defaultPrevented).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
  });

  // Level 6: otherwise nothing; untouched.
  it("level 6: with nothing running and nothing selected Escape does nothing and is left to the page", () => {
    const { doc, root } = mountTwo();
    expect(doc.getSelection().ids).toEqual([]);
    expect(key(root, "Escape").defaultPrevented).toBe(false);
    const surface = mountSurface();
    expect(key(surface.canvas, "Escape").defaultPrevented).toBe(false);
  });

  it("Escape cancels a gesture first, then clears the selection (two keys)", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    pointer(c1, "down", 20, 20);
    pointer(c1, "move", 40, 20);
    expect(doc.gesture?.kind).toBe("move");
    key(root, "Escape");
    expect(doc.gesture).toBeNull();
    expect(doc.getSelection().ids).toEqual(["a"]);
    pointer(c1, "up", 40, 20);
    expect(doc.getShape("a")).toMatchObject({ x: 10 });
    key(root, "Escape");
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("Escape works in a read-only document: it cancels what runs and clears the selection", () => {
    const { doc, root, c1 } = mountTwo();
    doc.setPageShapes(1, [rect("a", 10, 10)]);
    click(c1, 20, 20);
    doc.setReadOnly(true);
    expect(key(root, "Escape").defaultPrevented).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
  });
});

// Owner, 2026-12-07, "Remove the last point".
describe("Ctrl+Z while a polygon is open", () => {
  it("takes back the polygon's last point, with no step; on the first point it drops the polygon", () => {
    const { doc, root, c1 } = mountTwo({}, { tool: "polygon" });
    // a click as a person makes it: the pointer moves there first (the polygon follows it)
    const tap = (x: number, y: number): void => {
      pointer(c1, "move", x, y);
      click(c1, x, y);
    };
    tap(20, 20);
    tap(120, 20);
    tap(120, 80);
    expect(doc.gesture?.multiClick).toBe(true);
    root.focus();
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(doc.gesture?.multiClick).toBe(true);
    tap(60, 90);
    c1.dispatchEvent(new MouseEvent("dblclick", { clientX: 60, clientY: 90, bubbles: true }));
    expect(doc.gesture).toBeNull();
    const shapes = doc.getPageShapes(1);
    expect(shapes).toHaveLength(1);
    expect((shapes[0] as unknown as { points: unknown[] }).points).toEqual([
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 60, y: 90 },
    ]);
    // the polygon is one step
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(doc.getPageShapes(1)).toEqual([]);

    tap(20, 20);
    expect(key(root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(doc.gesture).toBeNull();
    expect(doc.canUndo()).toBe(false);
    expect(doc.canRedo()).toBe(true);
  });
});

describe("a page view's onBeforePress under a root binding", () => {
  it("runs after the binder moved the focus to the root: preventDefault in it cannot keep the focus", () => {
    installCanvasStubs();
    const root = document.createElement("div");
    const field = document.createElement("input");
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    root.append(canvas);
    document.body.append(field, root);
    const doc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
    const seen: (Element | null)[] = [];
    const view = createPageView(doc, 1, canvas, {
      onBeforePress: (event) => {
        seen.push(document.activeElement);
        event.preventDefault();
      },
    });
    const unbind = bindDocumentInput(doc, root);
    extra.push(() => {
      unbind();
      view.destroy();
      root.remove();
      field.remove();
    });
    field.focus();
    click(canvas, 20, 20);
    expect(seen).toEqual([root]);
    expect(document.activeElement).toBe(root);
  });
});

// A root that sits in an open shadow tree (a component's own template): the document-level listeners see
// every event retargeted to the host, so membership is read from the composed path and focus from the
// root's own tree (page-aware review of stage 5, item 3).
describe("a root inside an open shadow tree", () => {
  interface Shadowed {
    doc: AnnotationDocument;
    host: HTMLElement;
    shadow: ShadowRoot;
    root: HTMLDivElement;
    panel: HTMLDivElement;
    canvas: HTMLCanvasElement;
    outsideButton: HTMLButtonElement;
  }

  function mountShadowed(options: DocumentInputOptions = {}): Shadowed {
    installCanvasStubs();
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    const root = document.createElement("div");
    const panel = document.createElement("div");
    panel.className = "panel";
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    root.append(canvas, panel);
    shadow.appendChild(root);
    const outsideButton = document.createElement("button");
    document.body.append(host, outsideButton);
    const doc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
    doc.setPageShapes(1, [rect("a", 10, 10), rect("b", 100, 10)]);
    const view = createPageView(doc, 1, canvas);
    const unbind = bindDocumentInput(doc, root, options);
    extra.push(() => {
      unbind();
      view.destroy();
      host.remove();
      outsideButton.remove();
    });
    return { doc, host, shadow, root, panel, canvas, outsideButton };
  }

  /** Events as a browser sends them: composed, so they cross the shadow boundary. */
  const send = (target: EventTarget, type: string, init: Record<string, unknown> = {}): Event => {
    const base = { bubbles: true, cancelable: true, composed: true, button: 0, ...init };
    const event = type.startsWith("key") ? new KeyboardEvent(type, base) : new MouseEvent(type, base);
    if (type.startsWith("pointer")) {
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        isPrimary: { value: true },
        pointerType: { value: "mouse" },
      });
    }
    target.dispatchEvent(event);
    return event;
  };
  const press = (target: EventTarget, x = 20, y = 20): void => {
    for (const type of ["pointerdown", "mousedown"]) send(target, type, { clientX: x, clientY: y, buttons: 1 });
    for (const type of ["pointerup", "mouseup"]) send(target, type, { clientX: x, clientY: y, buttons: 0 });
  };
  const keyDown = (target: EventTarget, name: string): KeyboardEvent =>
    send(target, "keydown", { key: name }) as KeyboardEvent;

  it("a press on a page focuses the root in its own tree and a key from it acts", () => {
    const s = mountShadowed();
    press(s.canvas);
    expect(s.doc.getSelection().ids).toEqual(["a"]);
    expect(s.shadow.activeElement).toBe(s.root);
    expect(keyDown(s.root, "Delete").defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1).map((x) => x.id)).toEqual(["b"]);
    expect(s.doc.undo()).toBe(true);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
  });

  it("undo and redo keys act too", () => {
    const s = mountShadowed();
    press(s.canvas);
    keyDown(s.root, "Delete");
    const ctrlZ = send(s.root, "keydown", { key: "z", ctrlKey: true });
    expect(ctrlZ.defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
  });

  it("Escape (level 4) clears the selection when the key is aimed inside the root", () => {
    const s = mountShadowed();
    press(s.canvas);
    expect(s.doc.getSelection().ids).toEqual(["a"]);
    expect(keyDown(s.root, "Escape").defaultPrevented).toBe(true);
    expect(s.doc.getSelection().ids).toEqual([]);
  });

  it("with nothing focused after a press inside, a key on the body acts (the shadow host does not count as focus)", () => {
    const s = mountShadowed();
    press(s.canvas);
    s.root.blur();
    expect(document.activeElement).toBe(document.body);
    expect(keyDown(document.body, "Delete").defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1).map((x) => x.id)).toEqual(["b"]);
  });

  it("with the shadow host itself focused during a press inside, a key on the host acts (nothing in the root's tree has focus)", () => {
    const s = mountShadowed();
    s.host.tabIndex = 0;
    s.doc.select(["a"]);
    send(s.canvas, "pointerdown", { clientX: 20, clientY: 20, buttons: 1 });
    s.host.focus(); // the page hands the focus to the component while the button is down
    send(s.canvas, "pointerup", { clientX: 20, clientY: 20, buttons: 0 });
    expect(document.activeElement).toBe(s.host);
    expect(s.shadow.activeElement).toBeNull();
    expect(keyDown(s.host, "Delete").defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1).map((x) => x.id)).toEqual(["b"]);
  });

  it("a press outside the host: keys stay away until the next press inside", () => {
    const s = mountShadowed();
    press(s.canvas);
    press(s.outsideButton);
    s.outsideButton.focus();
    expect(keyDown(s.outsideButton, "Delete").defaultPrevented).toBe(false);
    expect(keyDown(s.outsideButton, "Escape").defaultPrevented).toBe(false);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
    expect(s.doc.getSelection().ids).toEqual(["a"]);
    // keyboard focus entering the root (no press) brings them back, as outside a shadow tree
    s.root.focus();
    expect(keyDown(s.root, "Delete").defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1)).toHaveLength(1);
  });

  it("a press on a part of the root that is outside, in the shadow tree, acts as a press outside", () => {
    const s = mountShadowed({ outside: ".panel" });
    press(s.canvas);
    press(s.panel);
    s.root.focus();
    expect(keyDown(s.panel, "Delete").defaultPrevented).toBe(false);
    expect(keyDown(s.root, "Delete").defaultPrevented).toBe(false);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
  });

  it("a gap click inside the shadow root clears the selection, and a press on a page does not", () => {
    const s = mountShadowed();
    press(s.canvas);
    expect(s.doc.getSelection().ids).toEqual(["a"]);
    press(s.panel);
    expect(s.doc.getSelection().ids).toEqual([]);
  });

  it("a key in a field of the shadow tree is the field's", () => {
    const s = mountShadowed();
    const input = document.createElement("input");
    s.root.appendChild(input);
    press(s.canvas);
    input.focus();
    expect(keyDown(input, "Delete").defaultPrevented).toBe(false);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
  });

  // A focus move between two nodes of one shadow tree is retargeted to the same host on both sides, so a
  // browser never delivers it to the document: the binder listens on the root's own tree as well.
  it("Tab into the root from a button beside it in the same shadow tree: Delete acts", () => {
    const s = mountShadowed();
    const beside = document.createElement("button");
    s.shadow.insertBefore(beside, s.root);
    s.doc.select(["a"]);
    // a press on the button beside the root: the last place is outside
    press(beside);
    beside.focus();
    expect(keyDown(s.root, "Delete").defaultPrevented).toBe(false);
    expect(s.doc.getPageShapes(1)).toHaveLength(2);
    // the focus moves into the root with no press (Tab): the event stays inside the shadow tree,
    // so only the listener on the tree hears it (the document's sees a host to a host move)
    s.root.focus();
    expect(keyDown(s.root, "Delete").defaultPrevented).toBe(true);
    expect(s.doc.getPageShapes(1).map((x) => x.id)).toEqual(["b"]);
  });

  it("listens for focus in the root's own shadow tree, and stops on unbind", () => {
    installCanvasStubs();
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    const root = document.createElement("div");
    shadow.appendChild(root);
    document.body.appendChild(host);
    extra.push(() => host.remove());
    const add = vi.spyOn(shadow, "addEventListener");
    const remove = vi.spyOn(shadow, "removeEventListener");
    const unbind = bindDocumentInput(createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] }), root);
    const added = add.mock.calls.filter((c) => c[0] === "focusin");
    expect(added).toHaveLength(1);
    unbind();
    const removed = remove.mock.calls.filter((c) => c[0] === "focusin");
    expect(removed).toHaveLength(1);
    expect(removed[0]?.[1]).toBe(added[0]?.[1]);
    // a root in the light DOM adds none to any shadow tree
    const light = document.createElement("div");
    document.body.appendChild(light);
    extra.push(() => light.remove());
    add.mockClear();
    bindDocumentInput(createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] }), light)();
    expect(add).not.toHaveBeenCalled();
  });
});
