import type { Point, ToolDef } from "../../contracts";
import { POLYGON_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { generateShapeId } from "../../kernel/ids";
import { createPolygon } from "../polygon";
import { commitDrawn } from "./gesture";

const MIN_VERTICES = 3;
/** A press this near the first point closes the polygon, in CSS pixels. */
const CLOSE_DISTANCE = 15;

/** Draws a polygon, a point with each press. A press on the first point or a double click closes it. */
export const polygonTool: ToolDef<"polygon"> = /* @__PURE__ */ defineTool({
  id: "polygon",
  label: "Polygon",
  shortcut: "P",
  cursor: POLYGON_CURSOR,
  shapeType: "polygon",
  adjustsSelection: true,
  begin(ctx, { point }) {
    const id = generateShapeId();
    let points: readonly Point[] = [point];
    let pointer = point;
    let isClosing = false;
    const isNear = (a: Point, b: Point, pixels: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) * ctx.scale < pixels;
    const canClose = (at: Point): boolean => points.length >= MIN_VERTICES && isNear(at, points[0]!, CLOSE_DISTANCE);
    const show = (): void => {
      const { style } = ctx;
      // On the first point the polygon is whole, as the press there would make it.
      const shape = canClose(pointer)
        ? createPolygon({ id, points, style })
        : createPolygon({ id, points: [...points, pointer], style: { ...style, fillOpacity: (style.fillOpacity ?? 1) / 2 } });
      ctx.preview({ kind: "draw", shapes: [shape] });
    };
    return {
      move(event) {
        pointer = event.point;
        show();
      },
      down(event) {
        pointer = event.point;
        // The first press of a double click has set the last point already.
        isClosing = event.clickCount > 1 || canClose(pointer);
        if (!isClosing && !isNear(pointer, points.at(-1)!, 1)) points = [...points, pointer];
        show();
      },
      up() {
        if (!isClosing) return "open";
        commitDrawn(ctx, points.length < MIN_VERTICES ? null : createPolygon({ id, points, style: ctx.style }), "Draw polygon");
        return "done";
      },
      cancel: () => ctx.preview(null),
      takeBack() {
        if (points.length < 2) return false;
        points = points.slice(0, -1);
        isClosing = false;
        show();
        return true;
      },
    };
  },
});
