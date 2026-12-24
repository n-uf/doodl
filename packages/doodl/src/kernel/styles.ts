import type { ShapeStyle } from "../contracts";

/** Whether a style's colour is one, and not left out or `"none"`. (Internal.) */
export const isPainted = (color: string | undefined): color is string => !!color && color !== "none";

/** The style of a new shape when nobody sets one. */
export const DEFAULT_STYLE: ShapeStyle = {
  fill: "#3B82F6",
  fillOpacity: 0.3,
  stroke: "#3B82F6",
  strokeWidth: 2,
  strokeOpacity: 1,
  blendMode: "normal",
};

/** A yellow marker. */
export const HIGHLIGHT_STYLE: ShapeStyle = {
  fill: "#FFEB3B",
  fillOpacity: 0.3,
  stroke: "none",
  strokeWidth: 0,
  blendMode: "multiply",
};

/** Solid black. It covers what is under it and removes nothing: a file still holds the text. */
export const REDACT_ZONE_STYLE: ShapeStyle = {
  fill: "#000000",
  fillOpacity: 1,
  stroke: "none",
  strokeWidth: 0,
  blendMode: "normal",
};

/** Marks what is to be redacted. */
export const REDACT_HIGHLIGHT_STYLE: ShapeStyle = {
  fill: "#FF5722",
  fillOpacity: 0.3,
  stroke: "none",
  strokeWidth: 0,
  blendMode: "multiply",
};

/** A blue box to annotate with. */
export const ANNOTATION_STYLE: ShapeStyle = {
  fill: "#3B82F6",
  fillOpacity: 0.2,
  stroke: "#3B82F6",
  strokeWidth: 2,
  strokeOpacity: 1,
  blendMode: "normal",
};
