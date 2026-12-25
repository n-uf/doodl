/** The small picture of a saved drawing: its marks without the document, as they lie to each other. */

import { annotationSchema, type AnnotationShape } from "@n-uf/doodl-react";
import { memo, type ReactElement } from "react";
import type { PlacedShape } from "@/lib/drawings";

/** The picture's size in the list (documents.css `.th`). */
export const THUMB = { w: 30, h: 22 };
/** The least it shows of a page (px), so that one small mark does not fill it. */
const LEAST = 130;
const AIR = 1.24;

/** The part of the page in the picture, in the page's px. */
export interface ThumbView {
  /** the page of the marks it shows (none on the web page) */
  page: number | undefined;
  shapes: AnnotationShape[];
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The marks of the first page that has some, with a little air around them; `null` without any. */
export function thumbView(marks: readonly PlacedShape[]): ThumbView | null {
  const page = marks[0]?.page;
  const shapes = marks.filter((mark) => mark.page === page).map((mark) => mark.shape);
  const boxes = shapes.map((shape) => annotationSchema.bounds(shape)).filter((b) => [b.x, b.y, b.width, b.height].every(Number.isFinite));
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const width = Math.max(...boxes.map((b) => b.x + b.width)) - left;
  const height = Math.max(...boxes.map((b) => b.y + b.height)) - top;
  const w = Math.max(width * AIR, (height * AIR * THUMB.w) / THUMB.h, LEAST);
  const h = (w * THUMB.h) / THUMB.w;
  return { page, shapes, x: left + width / 2 - w / 2, y: top + height / 2 - h / 2, w, h };
}

interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  points: { x: number; y: number }[];
  start: { x: number; y: number };
  end: { x: number; y: number };
  control?: { x: number; y: number };
  closed: boolean;
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
  fontSize: number;
}

const colour = (value: string | undefined) => (value && value !== "none" ? value : null);

function mark(shape: AnnotationShape, line: number): ReactElement | null {
  const g = shape as unknown as Geometry;
  const { fill, fillOpacity, stroke } = shape.style ?? {};
  const inside = colour(fill);
  const paint = { key: shape.id, fill: inside ?? "none", fillOpacity: fillOpacity ?? 1, stroke: colour(stroke) ?? inside ?? "currentColor", strokeWidth: line };
  const path = () => `M${g.points.map((p) => `${p.x} ${p.y}`).join("L")}`;
  switch (shape.type) {
    case "rect":
      return <rect {...paint} key={shape.id} x={g.x} y={g.y} width={g.width} height={g.height} />;
    case "ellipse":
      return <ellipse {...paint} key={shape.id} cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} />;
    case "polygon":
      return <path {...paint} key={shape.id} d={`${path()}Z`} />;
    case "freehand":
      return <path {...paint} key={shape.id} fill="none" strokeWidth={line * 1.2} d={path() + (g.closed ? "Z" : "")} />;
    // (an arrow's head is too small for the picture)
    case "line": {
      const bend = g.control ? `Q${g.control.x} ${g.control.y} ` : "L";
      return <path {...paint} key={shape.id} fill="none" d={`M${g.start.x} ${g.start.y}${bend}${g.end.x} ${g.end.y}`} />;
    }
    case "text":
      return (
        <text key={shape.id} x={g.x} y={g.y} dominantBaseline="hanging" fontSize={g.fontSize} fontWeight={600} fill={inside ?? "currentColor"} stroke="none">
          {g.text}
        </text>
      );
    // a line under or through words is too thin for the picture: every markup is shown by its boxes
    case "text-markup":
      return (
        <g key={shape.id} fill={inside ?? "#ffc400"} fillOpacity={0.5} stroke="none">
          {g.rects.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} />
          ))}
        </g>
      );
    default:
      return null;
  }
}

export const DrawingThumb = memo(function DrawingThumb({ marks }: { marks: readonly PlacedShape[] }) {
  const view = thumbView(marks);
  return (
    <svg viewBox={view ? `${view.x} ${view.y} ${view.w} ${view.h}` : `0 0 ${THUMB.w} ${THUMB.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {view?.shapes.map((shape) => mark(shape, (view.w / THUMB.w) * 1.5))}
    </svg>
  );
});
