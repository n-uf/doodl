/**
 * The page controller's text style: it starts from `initialTextStyle`, follows
 * `setTextStyle`, and keeps its value while no canvas is attached (a zoom
 * re-attaches). The attached path (the engine's own merge) is covered by the
 * browser tests.
 */

import { describe, expect, test, vi } from "vitest";
import { createPageAnnotationController } from "../page-annotation-controller";

const base = { pageWidth: 300, pageHeight: 200 };

describe("PageAnnotationController text style (no canvas attached)", () => {
  test("starts from the defaults, or from initialTextStyle over them", () => {
    expect(createPageAnnotationController(base).getTextStyle()).toStrictEqual({
      fontFamily: "sans-serif",
      fontSize: 16,
      fontWeight: "normal",
      fontStyle: "normal",
      textAlign: "left",
      opacity: 1,
    });
    const styled = createPageAnnotationController({
      ...base,
      initialTextStyle: { fontSize: 30, textAlign: "center", color: "#f00" },
    }).getTextStyle();
    expect(styled).toMatchObject({
      fontSize: 30,
      textAlign: "center",
      color: "#f00",
      fontFamily: "sans-serif",
    });
  });

  test("setTextStyle merges, ignores invalid values and fires textStyleChange once per change", () => {
    const controller = createPageAnnotationController(base);
    const seen = vi.fn();
    controller.on("textStyleChange", seen);

    controller.setTextStyle({ fontSize: 24, fontWeight: "bold" });
    expect(controller.getTextStyle()).toMatchObject({
      fontSize: 24,
      fontWeight: "bold",
      textAlign: "left",
    });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0]![0]).toMatchObject({ fontSize: 24 });

    // the same values again, and an invalid size: nothing changes, nothing fires
    controller.setTextStyle({ fontSize: 24 });
    controller.setTextStyle({ fontSize: -3 });
    expect(controller.getTextStyle().fontSize).toBe(24);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  test("getTextStyle returns a copy", () => {
    const controller = createPageAnnotationController(base);
    controller.getTextStyle().fontSize = 99;
    expect(controller.getTextStyle().fontSize).toBe(16);
  });

  test("addShape with asEdit and no canvas loads the shape, as a plain addShape does", () => {
    const controller = createPageAnnotationController(base);
    controller.addShape({ id: "a", type: "rect" } as never, { asEdit: true });
    controller.addShape({ id: "b", type: "rect" } as never);
    expect(controller.getShapes().map((s) => s.id)).toStrictEqual(["a", "b"]);
  });
});
