"use client";

/**
 * useAnnotationDocument - the one document behind all pages of a host.
 *
 * Creates an `AnnotationDocument` (or adopts one the host passes), keeps its
 * tool, style and read-only state in step with the options, optionally keeps its
 * marks in step with a controlled `shapes` map, and reports changes through
 * callbacks. Hand the result to `AnnotationDocumentProvider` so every
 * `PageAnnotationLayer` below joins it by `pageId`.
 */

import {
  createAnnotationDocument,
  type AnnotationDocument,
  type DocumentHistoryOptions,
  type DocumentHistoryState,
  type DocumentSelectionChangeEvent,
  type DrawShape,
  type DrawTool,
  type PageId,
  type PageIdInput,
  type ShapeClickEvent,
  type ShapesChangeMeta,
  type ShapeStyle,
} from "@n-uf/doodl";
import { useEffect, useRef, useState } from "react";
import { untagShapes } from "./shape-utils";

export interface UseAnnotationDocumentOptions {
  /** Adopt this document instead of creating one (the other options still apply to it). */
  document?: AnnotationDocument;
  /** Pages to define at creation: `{ id, width, height }` in page units (creation only). */
  pages?: readonly { id: PageIdInput; width: number; height: number }[];
  /**
   * History at creation: its options (`mode`, `maxEntries`, `coalesceMs`), or
   * `false` for a host that keeps its own undo. With `false` the document keeps no
   * history, `onHistoryChange` never fires, and the undo and redo keys
   * (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y) reach the host untouched; nothing
   * else changes (see `AnnotationDocumentOptions.history`).
   *
   * Creation only: read when the document is made, a later value does nothing. A
   * document passed as `document` keeps the history it was made with.
   */
  history?: DocumentHistoryOptions | false;
  /**
   * Controlled marks per page. Each page whose list changed is synced with
   * `setPageShapes`: no history, selection kept for marks that still exist. A page
   * that leaves the map is emptied. Pages of the map need not be mounted.
   */
  shapes?: ReadonlyMap<PageIdInput, readonly DrawShape[]>;
  /** Current tool (set on the document whenever it changes). */
  tool?: DrawTool;
  /** Current style (set on the document whenever it changes). */
  style?: ShapeStyle;
  /** Selection-only mode: pointer selection works, every edit and undo is refused. */
  readOnly?: boolean;
  /**
   * A page's marks changed through the document: a person's gesture, a command, an
   * undo or redo (also for pages that are not mounted), or the controller facade.
   * Host syncs (`shapes`, `setPageShapes` with the default origin) are not echoed.
   * `shapes` is untagged (no `pageId` field) and is the same array the controlled
   * `shapes` compare recognises, so writing it straight back costs nothing.
   */
  onShapesChange?: (pageId: PageId, shapes: DrawShape[], meta: ShapesChangeMeta) => void;
  /** The selection changed (ids in selection order, and grouped by page). */
  onSelectionChange?: (event: DocumentSelectionChangeEvent) => void;
  /** Undo/redo availability, labels and pages changed. */
  onHistoryChange?: (state: DocumentHistoryState) => void;
  /** A clickable non-selectable mark received a plain click in the select tool (including readOnly). */
  onShapeClick?: (event: ShapeClickEvent) => void;
}

/**
 * Create the document of a multi-page host (see `UseAnnotationDocumentOptions`).
 * The returned document is stable for the life of the component.
 */
export function useAnnotationDocument(
  options: UseAnnotationDocumentOptions = {}
): AnnotationDocument {
  const {
    document: external,
    shapes,
    tool,
    style,
    readOnly,
    onShapesChange,
    onSelectionChange,
    onHistoryChange,
    onShapeClick,
  } = options;

  // Created once; an adopted document wins. The unused one is a few Maps, no listeners.
  const [owned] = useState(() =>
    createAnnotationDocument({
      pages: options.pages,
      history: options.history,
      tool: readOnly ? "select" : tool,
      style,
      readOnly,
    })
  );
  const doc = external ?? owned;

  // Latest callbacks, so listeners are bound once per document.
  const callbacks = useRef({
    onShapesChange,
    onSelectionChange,
    onHistoryChange,
    onShapeClick,
  });
  useEffect(() => {
    callbacks.current = {
      onShapesChange,
      onSelectionChange,
      onHistoryChange,
      onShapeClick,
    };
  });

  /** Last array handed to `onShapesChange` per page (a host writing it back is a no-op). */
  const emitted = useRef(new Map<PageId, DrawShape[]>());
  /** Last list synced from the controlled `shapes` map per page. */
  const synced = useRef(new Map<PageId, readonly DrawShape[]>());

  useEffect(() => {
    const offs = [
      doc.on("shapesChange", (pageId, pageShapes, meta) => {
        if (meta.origin === "host") return;
        const out = [...untagShapes(pageShapes)];
        emitted.current.set(pageId, out);
        callbacks.current.onShapesChange?.(pageId, out, meta);
      }),
      doc.on("selectionChange", (event) => callbacks.current.onSelectionChange?.(event)),
      doc.on("historyChange", (state) => callbacks.current.onHistoryChange?.(state)),
      doc.on("shapeClick", (event) => callbacks.current.onShapeClick?.(event)),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [doc]);

  // Tool, style and read-only follow the options (only when given).
  useEffect(() => {
    if (readOnly !== undefined) {
      doc.setReadOnly(readOnly);
      if (readOnly && doc.tool !== "select") doc.setTool("select");
    }
  }, [doc, readOnly]);

  useEffect(() => {
    if (tool !== undefined) doc.setTool(doc.readOnly ? "select" : tool);
  }, [doc, tool, readOnly]);

  useEffect(() => {
    if (style !== undefined) doc.setStyle(style);
  }, [doc, style]);

  // Controlled marks: sync every page whose list changed.
  useEffect(() => {
    if (!shapes) return;
    const seen = new Set<PageId>();
    for (const [key, list] of shapes) {
      const pageId = String(key);
      seen.add(pageId);
      if (synced.current.get(pageId) === list) continue;
      synced.current.set(pageId, list);
      if (emitted.current.get(pageId) === list) continue;
      doc.setPageShapes(pageId, list);
    }
    for (const pageId of [...synced.current.keys()]) {
      if (seen.has(pageId)) continue;
      synced.current.delete(pageId);
      emitted.current.delete(pageId);
      doc.setPageShapes(pageId, []);
    }
  }, [doc, shapes]);

  return doc;
}
