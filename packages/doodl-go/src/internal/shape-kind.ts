/**
 * What a reader calls a shape. The kinds, labels and names are those of `@n-uf/doodl-react-pdf`'s `getAnnotationType`,
 * kept here so that nothing outside of `./pdf` imports a PDF package. (Internal, until they are in a lower package.)
 */
import type { BaseShape } from "@n-uf/doodl";
import type { LineShape, TextMarkupShape } from "@n-uf/doodl/shapes";

const LABELS: Readonly<Record<string, string>> = {
  "text-highlight": "Highlight",
  "text-underline": "Underline",
  "text-strikeout": "Strikeout",
  "text-squiggly": "Squiggly",
  text: "Text",
  freehand: "Freehand",
  line: "Line",
  arrow: "Arrow",
  rect: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
};

/** In the order of the type tree: kinds of one branch are side by side. */
export const SHAPE_KIND_ORDER: readonly string[] = /* @__PURE__ */ Object.keys(LABELS);

/** A shape's type, but a text markup by its kind (`"text-underline"`), and a line with a head is an `"arrow"`. */
export function getShapeKind(shape: BaseShape): string {
  if (shape.type === "text-markup") return `text-${(shape as TextMarkupShape).kind}`;
  if (shape.type !== "line") return shape.type;
  const { startHead = "none", endHead = "none" } = shape as LineShape;
  return startHead === "none" && endHead === "none" ? "line" : "arrow";
}

export const getShapeKindLabel = (kind: string): string => (Object.hasOwn(LABELS, kind) ? LABELS[kind]! : kind);

/** Kinds that are not known come last, by name. */
export function compareShapeKinds(a: string, b: string): number {
  const rank = (kind: string): number => (SHAPE_KIND_ORDER.indexOf(kind) + 1 || Infinity);
  const [first, second] = [rank(a), rank(b)];
  return first === second ? (a < b ? -1 : Number(a > b)) : first - second;
}
