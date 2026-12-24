import type { CursorDescriptor, CursorName } from "../contracts";

const svg = (): string => {
  throw new Error("v2 stub: implemented in Stage 1");
};

// The hotspots stand in for those of the drawings Stage 1 makes.
/** The cursors of the built-in tools. */
export const CURSORS: Readonly<Record<CursorName, CursorDescriptor>> = {
  select: { viewBox: 24, hotspot: [3, 3], svg, fallback: "default" },
  rect: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  ellipse: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  line: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  arrow: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  freehand: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  highlighter: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  polygon: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  text: { viewBox: 24, hotspot: [12, 12], svg, fallback: "text" },
  eraser: { viewBox: 24, hotspot: [12, 12], svg, fallback: "crosshair" },
  "text-markup": { viewBox: 24, hotspot: [12, 12], svg, fallback: "text" },
  "text-erase": { viewBox: 24, hotspot: [12, 12], svg, fallback: "text" },
};

/** A CSS `cursor` value of a drawing. The colour can come from a saved file: only what a CSS colour is written with is taken. */
export const cursorToCss: (cursor: CursorDescriptor, color?: string) => string = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
