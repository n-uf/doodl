import { createLine, createRect, createTextMarkup } from "@n-uf/doodl/shapes";
import { createAnnotationTools } from "@n-uf/doodl-react";
import { describe, expect, it } from "vitest";
import { ANNOTATION_TYPE_ICONS, ANNOTATION_TYPE_LABELS, ANNOTATION_TYPE_ORDER, compareAnnotationTypes, getAnnotationDisplayInfo, getAnnotationType } from "./annotation-display";

const points = { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };

describe("annotation types", () => {
  it("tell the kinds of markup apart, and an arrow from a line", () => {
    expect(getAnnotationType(createTextMarkup({ kind: "squiggly", rects: [], text: "" }))).toBe("text-squiggly");
    expect(getAnnotationType(createLine(points))).toBe("line");
    expect(getAnnotationType(createLine({ ...points, startHead: "arrow" }))).toBe("arrow");
    expect(getAnnotationType(createRect({ x: 0, y: 0, width: 1, height: 1 }))).toBe("rect");
  });

  it("have a label, an icon and a place for all that the tools make", () => {
    expect(Object.keys(ANNOTATION_TYPE_LABELS).sort()).toEqual([...ANNOTATION_TYPE_ORDER].sort());
    expect(Object.keys(ANNOTATION_TYPE_ICONS).sort()).toEqual([...ANNOTATION_TYPE_ORDER].sort());
    const kinds = createAnnotationTools().flatMap(({ textAction }) => (textAction?.action === "markup" ? [`text-${textAction.kind}`] : []));
    for (const kind of kinds) expect(ANNOTATION_TYPE_ORDER).toContain(kind);
  });

  it("fall back for a shape of the host's", () => {
    expect(getAnnotationDisplayInfo("stamp")).toEqual({ label: "STAMP", icon: "?" });
    expect(["stamp", "rect", "text-highlight"].sort(compareAnnotationTypes)).toEqual(["text-highlight", "rect", "stamp"]);
  });
});
