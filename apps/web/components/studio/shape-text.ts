"use client";

/**
 * The text of a mark: what it holds, or what lies under it in the text layer. And the words an area mark is stored with:
 * `@n-uf/doodl` leaves them to the host, so the studio reads them when a mark is drawn or moved.
 */

import type { DoodlDocument, PageId } from "@n-uf/doodl";
import { annotationSchema, type AnnotationShape } from "@n-uf/doodl-react";
import { createTextLayerIndex, extractTextInBounds, extractTextInShape, type TextLayerIndex } from "@n-uf/doodl/text-layer";
import { useLayoutEffect, useRef } from "react";

export interface ShapeText {
  content: string;
  source: "shape-property" | "dom-intersection" | "none";
}

const NONE: ShapeText = { content: "", source: "none" };
/** The marks that stand round text without being made of it. */
const AREA = new Set<AnnotationShape["type"]>(["rect", "ellipse", "polygon", "freehand"]);

/**
 * Reads the text of marks, one after the other, at one zoom: each layer is read once. Without a layer (a PDF page that
 * is not drawn) a mark has what it is stored with.
 */
export function shapeTextReader(scale: number): (shape: AnnotationShape, layer: HTMLElement | null) => ShapeText {
  const indexes = new Map<HTMLElement, TextLayerIndex>();
  const indexOf = (layer: HTMLElement): TextLayerIndex => {
    let index = indexes.get(layer);
    if (!index) indexes.set(layer, (index = createTextLayerIndex(layer, { scale })));
    return index;
  };
  return (shape, layer) => {
    const own = shape.text ?? "";
    const stored: ShapeText = own ? { content: own, source: "shape-property" } : NONE;
    if (shape.type === "text" || !layer) return stored;
    try {
      if (shape.type === "text-markup") {
        const content = shape.rects
          .map((rect) => extractTextInBounds(indexOf(layer), rect))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        return content ? { content, source: "dom-intersection" } : stored;
      }
      // an area over a blank part has no text, which is an answer too
      if (!AREA.has(shape.type)) return stored;
      const content = extractTextInShape(indexOf(layer), shape, annotationSchema, { snap: "word" });
      return { content, source: content ? "dom-intersection" : "none" };
    } catch {
      return stored; // a layer that cannot be measured
    }
  };
}

/** What of a mark says where it is. */
const placeOf = (shape: AnnotationShape) => JSON.stringify({ ...shape, style: undefined, text: undefined });

/** The text layer a page of a document lies on, and its zoom. `null`: there is none now. */
export type LayerOfPage = (pageId: PageId) => { layer: HTMLElement; scale: number } | null;

/**
 * Stores the words under an area mark the visitor draws or moves in its `text`, in the same step of undo. A mark that
 * comes with a text keeps it, and a layer that has nothing drawn changes nothing.
 */
export function useCaptureText(doc: DoodlDocument<AnnotationShape>, layerOf: LayerOfPage): void {
  const latest = useRef(layerOf);
  useLayoutEffect(() => {
    latest.current = layerOf;
  });
  useLayoutEffect(
    () =>
      doc.on("change", ({ id: transaction, origin, patches }) => {
        if (origin !== "user") return;
        const words = patches.flatMap(({ pageId, id, before, after }) => {
          if (!after || !AREA.has(after.type) || (before ? placeOf(before) === placeOf(after) : !!after.text)) return [];
          const place = latest.current(pageId);
          if (!place || !place.layer.textContent?.trim()) return [];
          const { content, source } = shapeTextReader(place.scale)(after, place.layer);
          // (`shape-property`: what it has already, as the layer could not be read)
          return source !== "shape-property" && content !== (after.text ?? "") ? [{ id, content }] : [];
        });
        if (words.length) doc.amendTransaction(transaction, (tx) => words.forEach(({ id, content }) => tx.update(id, (shape) => ({ ...shape, text: content }))));
      }),
    [doc],
  );
}
