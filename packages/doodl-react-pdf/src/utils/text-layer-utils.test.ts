import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAnnotationTextLayer,
  getAnnotationTextLayersByPage,
  PDF_TEXT_LAYER_SELECTOR,
} from "./text-layer-utils";

/** jsdom has no layout: a layer measures 100x100 unless it is marked `data-collapsed`. */
function stubLayout(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const size = this.hasAttribute("data-collapsed") ? 0 : 100;
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: size,
        bottom: size,
        width: size,
        height: size,
        toJSON: () => ({}),
      } as DOMRect;
    },
  );
}

/** A react-pdf style page: `.react-pdf__Page[data-page-number]` holding a text layer. */
function addPage(
  parent: HTMLElement,
  pageNumber: number,
  options: { collapsed?: boolean } = {},
): HTMLElement {
  const page = document.createElement("div");
  page.className = "react-pdf__Page";
  page.setAttribute("data-page-number", String(pageNumber));
  const layer = document.createElement("div");
  layer.className = "react-pdf__Page__textContent";
  if (options.collapsed) layer.setAttribute("data-collapsed", "");
  page.appendChild(layer);
  parent.appendChild(page);
  return layer;
}

/** A text layer outside any numbered page (text mode). */
function addLooseLayer(parent: HTMLElement): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "react-pdf__Page__textContent";
  parent.appendChild(layer);
  return layer;
}

let host: HTMLElement;

beforeEach(() => {
  stubLayout();
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  host.remove();
  vi.restoreAllMocks();
});

describe("getAnnotationTextLayersByPage", () => {
  it("maps every rendered page to its own text layer", () => {
    const p1 = addPage(host, 1);
    const p2 = addPage(host, 2);
    const p3 = addPage(host, 3);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect([...map.keys()]).toEqual([1, 2, 3]);
    expect(map.get(1)).toBe(p1);
    expect(map.get(2)).toBe(p2);
    expect(map.get(3)).toBe(p3);
  });

  it("a layer outside any page does not overwrite page 1", () => {
    const p1 = addPage(host, 1);
    addPage(host, 2);
    addLooseLayer(host);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect(map.get(1)).toBe(p1);
    expect(map.size).toBe(2);
  });

  it("a layer outside any page, found first, does not hide the numbered pages after it", () => {
    addLooseLayer(host);
    const p1 = addPage(host, 1);
    const p2 = addPage(host, 2);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect(map.get(1)).toBe(p1);
    expect(map.get(2)).toBe(p2);
    expect(map.size).toBe(2);
  });

  it("with no numbered page, the first layer outside any page is page 1", () => {
    const first = addLooseLayer(host);
    addLooseLayer(host);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect([...map.keys()]).toEqual([1]);
    expect(map.get(1)).toBe(first);
  });

  it("leaves a collapsed (0x0) layer out, and the others in", () => {
    addPage(host, 1, { collapsed: true });
    const p2 = addPage(host, 2);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect(map.has(1)).toBe(false);
    expect(map.get(2)).toBe(p2);
  });

  it("a collapsed layer outside any page never becomes page 1", () => {
    const collapsed = addLooseLayer(host);
    collapsed.setAttribute("data-collapsed", "");
    const p2 = addPage(host, 2);

    const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

    expect(map.has(1)).toBe(false);
    expect(map.get(2)).toBe(p2);
  });

  it("scopes the query to the container", () => {
    const other = document.createElement("div");
    document.body.appendChild(other);
    try {
      addPage(other, 1);
      const mine = addPage(host, 1);

      const map = getAnnotationTextLayersByPage(PDF_TEXT_LAYER_SELECTOR, host);

      expect(map.get(1)).toBe(mine);
      expect(map.size).toBe(1);
    } finally {
      other.remove();
    }
  });
});

describe("getAnnotationTextLayer", () => {
  it("returns the first layer that has dimensions, even behind a collapsed one", () => {
    addPage(host, 1, { collapsed: true });
    const p2 = addPage(host, 2);

    expect(getAnnotationTextLayer()).toBe(p2);
  });

  it("returns null when every layer is collapsed", () => {
    addPage(host, 1, { collapsed: true });

    expect(getAnnotationTextLayer()).toBeNull();
  });
});
