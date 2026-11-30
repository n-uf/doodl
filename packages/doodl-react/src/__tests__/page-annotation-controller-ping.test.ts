/**
 * PageAnnotationController.ping: one id as before, several in one call.
 */

import { createAnnotationDocument, type DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PageAnnotationController } from "../page-annotation-controller";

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

const rect = (id: string, x: number, y: number): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y,
    width: 50,
    height: 16,
    style: { stroke: "#000", strokeWidth: 1, fill: "none", opacity: 1 },
  }) as unknown as DrawShape;

/** The pings the page's view holds (the effects the render driver draws). */
function pings(controller: PageAnnotationController): Map<string, Record<string, unknown>> {
  const c = controller as unknown as {
    _doodl: { _view: { _pings: Map<string, Record<string, unknown>> } } | null;
    _view: { _pings: Map<string, Record<string, unknown>> } | null;
  };
  return (c._doodl?._view ?? c._view)!._pings;
}

describe("PageAnnotationController.ping", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.spyOn(performance, "now").mockReturnValue(1000);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const standalone = () => {
    const controller = new PageAnnotationController({
      pageWidth: 200,
      pageHeight: 100,
      initialShapes: [rect("a", 20, 20), rect("b", 120, 20), rect("c", 20, 60)],
    });
    controller.attach(fakeCanvas());
    return controller;
  };

  test("a single id still pings one shape", () => {
    const controller = standalone();
    controller.ping("a", { type: "halo" });
    expect([...pings(controller).keys()]).toEqual(["a"]);
    expect(pings(controller).get("a")).toMatchObject({ type: "halo", startTime: 1000 });
    controller.detach();
  });

  test("several ids and the new options play as one run", () => {
    const controller = standalone();
    controller.ping(["c", "a", "b"], {
      type: "ring",
      timing: "sequence",
      stagger: 120,
      fill: [0, 221, 255],
    });
    const byId = Object.fromEntries(
      [...pings(controller)].map(([id, e]) => [id, e.startTime]),
    );
    // reading order: a, b (the top line), then c
    expect(byId).toEqual({ a: 1000, b: 1120, c: 1240 });
    expect(pings(controller).get("a")).toMatchObject({ fill: [0, 221, 255] });
    controller.detach();
  });

  test("on a shared document the marks of this page play, others are skipped", () => {
    const doc = createAnnotationDocument();
    const controller = new PageAnnotationController({
      pageWidth: 200,
      pageHeight: 100,
      document: doc,
      pageId: 1,
      initialShapes: [rect("a", 20, 20), rect("b", 120, 20)],
    });
    // a real mark on page 2 of the same document, with no view attached
    doc.setPageShapes(2, [rect("on-page-2", 20, 20)]);
    expect(doc.pageOf("on-page-2")).toBeDefined();
    expect(doc.pageOf("on-page-2")).not.toBe(doc.pageOf("a"));
    controller.attach(fakeCanvas());

    controller.ping(["b", "a", "on-page-2"], { type: "ring", timing: "lead" });

    // page 1's view plays only its own marks; the lead goes to the first in reading order
    const quiet = Object.fromEntries(
      [...pings(controller)].map(([id, e]) => [id, !!e.quiet]),
    );
    expect(quiet).toEqual({ a: false, b: true });
    // a page's controller pings its own page: the page-2 mark is neither
    // played here nor queued for page 2 (the document's own `ping` does that)
    expect(pings(controller).has("on-page-2")).toBe(false);
    expect(doc.pendingPingIds(2)).toEqual([]);
    controller.detach();
  });

  test("does nothing before attach", () => {
    const controller = new PageAnnotationController({ pageWidth: 200, pageHeight: 100 });
    expect(() => controller.ping(["a", "b"])).not.toThrow();
  });
});
