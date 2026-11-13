// @vitest-environment jsdom
/**
 * bindDocumentInput with two page views in one root: one selection across
 * pages, keys only while focus is in the root, gap clicks, select-all, nudge,
 * a drag clamped to its start page, and a polygon finished by a press on
 * another page.
 */

import { afterEach, describe, expect, it } from "vitest";
import { click, drag, installCanvasStubs, key, pointer } from "../../__tests__/doodl-harness";
import { createPageView, getPageViews, type PageView } from "../../page-view";
import type { RectShape } from "../../shapes/rect/types";
import { createAnnotationDocument, type AnnotationDocument } from "../annotation-document";
import { bindDocumentInput, type DocumentInputOptions } from "../input-binder";

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

function rect(id: string, x: number, y: number, w = 30, h = 30): RectShape {
  return { id, type: "rect", x, y, width: w, height: h, style: STYLE };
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

function mountTwo(options: DocumentInputOptions = {}): Two {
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
  });
  const v1 = createPageView(doc, 1, c1);
  const v2 = createPageView(doc, 2, c2);
  const unbind = bindDocumentInput(doc, root, options);
  t = { doc, root, gap, c1, c2, v1, v2, unbind };
  return t;
}

afterEach(() => {
  if (!t) return;
  t.unbind();
  t.v1.destroy();
  t.v2.destroy();
  t.root.remove();
  t = null;
});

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

  it("a press on an element nested in the root focuses the root, even when the page stops it", () => {
    const { root, gap } = mountTwo();
    const inner = document.createElement("span");
    gap.appendChild(inner);
    inner.addEventListener("pointerdown", (e) => e.stopPropagation());
    expect(document.activeElement).toBe(document.body);
    click(inner, 1, 1);
    expect(document.activeElement).toBe(root);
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
  });

  describe("outside", () => {
    const OUTSIDE = '[data-part="drawer"], [data-part="thumbs"]';

    function addPanel(root: HTMLElement): { panel: HTMLElement; input: HTMLInputElement; button: HTMLButtonElement; text: HTMLElement } {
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
    key(input, "Backspace");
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

  it("Ctrl+A selects the active page's marks; arrows nudge only with a selection", () => {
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

  it("Escape cancels a running gesture first, then clears the selection", () => {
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

  it("views register with the document and leave on destroy", () => {
    const { doc, v1 } = mountTwo();
    expect(getPageViews(doc)).toHaveLength(2);
    v1.destroy();
    expect(getPageViews(doc)).toHaveLength(1);
    expect(doc.viewCount(1)).toBe(0);
  });
});
