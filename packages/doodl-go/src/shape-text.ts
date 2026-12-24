import { annotationSchema, type AnnotationShape } from "@n-uf/doodl-react";
import { extractTextInShape, type TextLayerIndex } from "@n-uf/doodl/text-layer";

/** The text of a shape, and where it is from: the shape has it, or it is under the shape in the page's text. */
export interface ShapeText {
  readonly content: string;
  readonly source: "shape" | "text-layer" | "none";
}

export function readShapeText(shape: AnnotationShape, index: TextLayerIndex | null): ShapeText {
  if (shape.text) return { content: shape.text, source: "shape" };
  const content = index ? extractTextInShape(index, shape, annotationSchema, { snap: "word" }) : "";
  return { content, source: content ? "text-layer" : "none" };
}
