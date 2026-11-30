/**
 * PageAnnotationController.ping: one id as before, several in one call.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

const doodl = vi.hoisted(() => ({
  ping: vi.fn(),
  on: vi.fn(),
  destroy: vi.fn(),
  setShapes: vi.fn(),
}));

vi.mock("@n-uf/doodl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@n-uf/doodl")>()),
  createDoodl: () => doodl,
}));

import { PageAnnotationController } from "../page-annotation-controller";

function attached(): PageAnnotationController {
  const controller = new PageAnnotationController({
    pageWidth: 200,
    pageHeight: 100,
  } as never);
  controller.attach(document.createElement("canvas"));
  return controller;
}

describe("PageAnnotationController.ping", () => {
  beforeEach(() => {
    doodl.ping.mockClear();
  });

  test("a single id passes through as before", () => {
    attached().ping("a", { type: "halo" });
    expect(doodl.ping).toHaveBeenCalledWith("a", { type: "halo" });
  });

  test("several ids and the new options pass through in one call", () => {
    const options = {
      type: "spotlight",
      timing: "sequence",
      stagger: 120,
      order: "reading",
      fill: [0, 221, 255],
      reducedMotion: false,
    } as const;
    attached().ping(["a", "b", "c"], options as never);
    expect(doodl.ping).toHaveBeenCalledTimes(1);
    expect(doodl.ping).toHaveBeenCalledWith(["a", "b", "c"], options);
  });

  test("does nothing before attach", () => {
    const controller = new PageAnnotationController({
      pageWidth: 200,
      pageHeight: 100,
    } as never);
    controller.ping(["a", "b"]);
    expect(doodl.ping).not.toHaveBeenCalled();
  });
});
