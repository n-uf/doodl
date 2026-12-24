"use client";

/**
 * PageAnnotationLayer - one page of a document as an overlay on whatever shows the page
 *
 * It mounts a view (`mountView`) of a `DoodlDocument` on a pooled canvas for as long as it is rendered, so a
 * list of pages can take pages away and bring them back: the shapes, the undo, the selection and a running
 * animation are the document's. Everything is in page units; only the view knows the scale.
 *
 * The document is the `doc` prop, else that of a `<DoodlDocumentProvider>`, else one of the layer's own.
 */

import {
  DEFAULT_STYLE,
  type BaseShape,
  type DocumentSnapshot,
  type DoodlDocument,
  type PageId,
  type PageSnapshot,
  type PageView,
  type PageViewOptions,
  type Point,
} from "@n-uf/doodl";
import { bindTextLayer, type PendingTextSelection, type TextLayerController, type TextLayerOptions } from "@n-uf/doodl/text-layer";
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { createAnnotationDocument, setPageShapes, type AnnotationShape, type AnnotationToolsOptions } from "./annotation-document";
import { annotationCanvasPool } from "./canvas-pool";
import { useOwnDocument, useProvidedDocument } from "./document-context";
import { useDocumentKeyboard, type DocumentKeyboardOptions } from "./use-document-keyboard";
import { useDocumentEvents, useDocumentSettings, type DocumentEventHandlers, type DocumentSettings } from "./use-document-props";
import { useAttachedView, type AttachedCanvas } from "./use-page-view";
import { useTextEditing } from "./use-text-editing";

/**
 * The settings and the events that are the document's (`DocumentSettings`, `DocumentEventHandlers`) are for a
 * layer that is alone with its document. Where several show one, each would say them: use the document itself,
 * or `useDocumentSettings` and `useDocumentEvents` once. (`onShapeClick` is of the layer's own page alone.)
 */
export interface PageAnnotationLayerProps<TShape extends BaseShape = AnnotationShape>
  extends DocumentSettings,
    Omit<DocumentEventHandlers<TShape>, "onHistoryChange"> {
  /**
   * The document the page is of. Left out: that of the `<DoodlDocumentProvider>` above, and without one the
   * layer makes its own (`createAnnotationDocument`), which it keeps while it is mounted.
   */
  doc?: DoodlDocument<TShape>;
  /** Which page of the document (default `"main"`). The layer adds it, or sets its size. */
  pageId?: PageId;
  /** Page width in native units (e.g., PDF points at 72 DPI) */
  pageWidth: number;
  /** Page height in native units */
  pageHeight: number;
  /** CSS pixels per page unit. A change keeps the selection, the undo and a gesture that is under way. */
  scale: number;

  /** Ref to the DOM text layer the text markup tools work on */
  textLayerRef?: React.RefObject<HTMLElement | null>;
  /** The text layer itself (alternative to `textLayerRef`) */
  textLayerElement?: HTMLElement | null;
  /**
   * `"commit"` (default): text that is selected with a text tool is marked at once. `"host"`: it is shown and
   * waits for `onPendingSelection` to `commit` or `cancel` it.
   */
  selectionMode?: TextLayerOptions["selectionMode"];
  /** With `"host"`: erasing text markup waits for the host too (default false) */
  interceptErase?: boolean;
  /** Called with a selection that waits for you (`selectionMode="host"`) */
  onPendingSelection?: (pending: PendingTextSelection) => void;
  /** Join a new text markup with those of its kind it touches (default true) */
  mergeHighlights?: boolean;
  /**
   * `true`: with a text tool a finger marks and erases text by dragging over it, and two fingers scroll and zoom.
   * Default false: a finger scrolls the page. A mouse and a pen always drag. (`touch` is for the canvas.)
   */
  textTouch?: TextLayerOptions["touch"];
  /** The text layer's controller, while there is one: its index, and the pending selection */
  textControllerRef?: React.Ref<TextLayerController>;

  /**
   * The shapes of the page, for a host that keeps them itself: the page is made to hold these. Leave it out
   * where the document is yours. What comes in this way is a transaction of the origin `"sync"`: it is not
   * reported by `onShapesChange`, and undo does not take it back.
   */
  shapes?: PageSnapshot<TShape>;
  /**
   * For a layer with a document of its own: whether the highlighter and the text markup tools draw in their own
   * colours or in the document's style, as the other tools do (default: `"document"` if it begins with a `style`).
   */
  toolColors?: AnnotationToolsOptions["colors"];

  /** Whether the layer is mounted (default true) */
  enabled?: boolean;
  /** Shows and selects, and changes nothing, on this layer alone (default false) */
  readOnly?: boolean;
  /** What happens to a shape that reaches over the edge of the page (default `"constrain"`) */
  boundsPolicy?: PageViewOptions["boundsPolicy"];
  /** `false`: a finger or a pen does nothing here (default true) */
  touch?: boolean;
  /**
   * The keys of the document: undo, redo, delete, escape and nudge (default: on for a layer with a document
   * of its own, off otherwise, as a document has several layers; `useDocumentKeyboard` binds them once).
   */
  keyboard?: boolean | DocumentKeyboardOptions;
  /**
   * Take the canvas from the shared pool (default true), which is for the many pages of a scrolling document.
   * Without it every mount makes a canvas, and its memory goes with the layer; for a single very large one.
   */
  usePool?: boolean;
  /** Cap on the pixel ratio of the canvas, for one that would be too large: marks are softer, never wrong */
  maxDevicePixelRatio?: number;
  /** The thinnest a stroke is drawn, in CSS pixels (default 0). Stored widths stay. */
  minStrokePx?: number;
  /** Tools whose press on the selection adjusts it instead of drawing. Default: those that say so. `[]`: none. */
  selectionAdjustingTools?: PageViewOptions["selectionAdjustingTools"];
  /** Cursors by tool in place of doodl's, as CSS values, or `false` for the browser's own */
  cursors?: PageViewOptions["cursors"];
  /** Called at each press before the view reads it. What it changes counts for this very press. */
  onBeforePress?: (event: PointerEvent, point: Point) => void;

  /** The page's shapes changed, by the user, an undo or a call on the document */
  onShapesChange?: (shapes: PageSnapshot<TShape>) => void;
  /** What undo and redo can do on this page changed */
  onHistoryChange?: (state: DocumentSnapshot["history"]) => void;

  /** The document, also one the layer made */
  docRef?: React.Ref<DoodlDocument<TShape>>;
  /** The view, while it is mounted */
  viewRef?: React.Ref<PageView<TShape>>;
  /** Additional className */
  className?: string;
  /** Additional styles */
  style_?: React.CSSProperties;
}

/** Changes of the page that the layer tells its host of. */
function usePageEvents<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  pageId: PageId,
  { onShapesChange, onHistoryChange }: Pick<PageAnnotationLayerProps<TShape>, "onShapesChange" | "onHistoryChange">
): void {
  const latest = useRef({ onShapesChange, onHistoryChange });
  useLayoutEffect(() => {
    latest.current = { onShapesChange, onHistoryChange };
  });
  // (a passive effect: when the layer goes, text that is still being typed is committed before it is taken down)
  useEffect(() => {
    let history = doc.historyState(pageId);
    const off = [
      doc.on("change", ({ origin, pageIds }) => {
        // (what the host's own state says is no news to it, and would go round for ever)
        if (origin !== "sync" && pageIds.includes(pageId)) latest.current.onShapesChange?.(doc.getPageSnapshot(pageId));
      }),
      doc.subscribe(() => {
        const now = doc.historyState(pageId);
        if (now === history) return;
        history = now;
        latest.current.onHistoryChange?.(now);
      }),
    ];
    return () => off.forEach((end) => end());
  }, [doc, pageId]);
}

/** Where an element is in the box it is positioned in. */
function useOffsetOf(element: HTMLElement | null, scale: number): { left: number; top: number } {
  const [offset, setOffset] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const update = (): void => {
      const box = element?.getBoundingClientRect();
      const parent = element?.offsetParent?.getBoundingClientRect();
      const left = box && parent ? box.left - parent.left : 0;
      const top = box && parent ? box.top - parent.top : 0;
      setOffset((was) => (was.left === left && was.top === top ? was : { left, top }));
    };
    update();
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, scale]);
  return offset;
}

export function PageAnnotationLayer<TShape extends BaseShape = AnnotationShape>(props: PageAnnotationLayerProps<TShape>): React.ReactElement | null {
  const {
    doc: givenDoc,
    pageId = "main",
    pageWidth,
    pageHeight,
    scale,
    textLayerRef,
    textLayerElement,
    selectionMode,
    interceptErase,
    onPendingSelection,
    mergeHighlights,
    textTouch,
    textControllerRef,
    shapes,
    tool,
    style,
    toolColors,
    textStyle,
    renderConfig,
    enabled = true,
    readOnly = false,
    boundsPolicy,
    touch,
    keyboard,
    usePool = true,
    maxDevicePixelRatio,
    minStrokePx,
    selectionAdjustingTools,
    cursors,
    onBeforePress,
    onSelectionChange,
    onShapeClick,
    onToolChange,
    onStyleChange,
    onTextStyleChange,
    docRef,
    viewRef,
    className,
    style_,
  } = props;

  // --- The document ---------------------------------------------------------

  const provided = useProvidedDocument<TShape>();
  const shared = givenDoc ?? provided;
  const doc = useOwnDocument(
    shared,
    () =>
      createAnnotationDocument({
        pages: [{ id: pageId, size: { width: pageWidth, height: pageHeight }, shapes: shapes as PageSnapshot | undefined as PageSnapshot<AnnotationShape> | undefined }],
        tool,
        style: { ...DEFAULT_STYLE, ...style },
        textStyle,
        renderConfig,
        toolColors: toolColors ?? (style ? "document" : "tool"),
      }) as unknown as DoodlDocument<TShape>
  );

  // What the props say of the page. A layout effect, so the first picture has it.
  useLayoutEffect(() => doc.setPage(pageId, { width: pageWidth, height: pageHeight }), [doc, pageId, pageWidth, pageHeight]);
  useLayoutEffect(() => {
    if (shapes) setPageShapes(doc, pageId, shapes);
  }, [doc, pageId, shapes]);
  useDocumentSettings(doc, { tool, style, textStyle, renderConfig });

  usePageEvents(doc, pageId, props);
  useDocumentEvents(doc, {
    onSelectionChange,
    onShapeClick: (event) => event.pageId === pageId && onShapeClick?.(event),
    onToolChange,
    onStyleChange,
    onTextStyleChange,
  });

  // --- The view -------------------------------------------------------------

  const containerRef = useRef<HTMLDivElement>(null);
  const width = Math.round(pageWidth * scale);
  const height = Math.round(pageHeight * scale);

  const text = useTextEditing({ doc, pageId, scale, boundsPolicy });
  const { flush } = text;
  // The page goes away with an editor open: what is typed is committed now, while its element is still there.
  useLayoutEffect(() => flush, [flush, enabled, doc, pageId]);

  const attach = (): AttachedCanvas | null => {
    const container = containerRef.current;
    if (!container) return null;
    const canvas = usePool ? annotationCanvasPool.acquire(width, height, maxDevicePixelRatio) : document.createElement("canvas");
    // Block, so no line box adds a gap under it. The container leaves the pointer to its children.
    canvas.style.display = "block";
    canvas.style.pointerEvents = "auto";
    container.prepend(canvas);
    return {
      canvas,
      detach() {
        canvas.remove();
        if (usePool) annotationCanvasPool.release(canvas);
      },
    };
  };
  const view = useAttachedView(
    doc,
    {
      pageId,
      scale,
      width,
      height,
      readOnly,
      boundsPolicy,
      touch,
      maxDpr: maxDevicePixelRatio,
      minStrokePx,
      selectionAdjustingTools,
      cursors,
      onBeforePress(event, point) {
        text.onBeforePress();
        onBeforePress?.(event, point);
      },
      onEditText: text.onEditText,
    },
    attach,
    `${enabled} ${usePool}`
  );
  useLayoutEffect(() => {
    // The view sized the canvas, and its pixel ratio; the pool's books follow.
    if (view && usePool) annotationCanvasPool.resized(view.canvas, width, height);
  }, [view, usePool, width, height, maxDevicePixelRatio]);

  useImperativeHandle(docRef, () => doc, [doc]);
  // (`null` until there is one, which is what a ref says then)
  useImperativeHandle(viewRef, () => view!, [view]);

  const rootOf = useCallback(() => containerRef.current, []);
  useDocumentKeyboard(doc, rootOf, enabled && (keyboard ?? !shared));

  // --- The text layer -------------------------------------------------------

  const textLayer = textLayerElement ?? textLayerRef?.current ?? null;
  const offset = useOffsetOf(textLayer, scale);
  const [textController, setTextController] = useState<TextLayerController | null>(null);
  const pendingRef = useRef(onPendingSelection);
  useLayoutEffect(() => {
    pendingRef.current = onPendingSelection;
  });
  useEffect(() => {
    if (!view || !textLayer) return;
    const controller = bindTextLayer(view, textLayer, {
      selectionMode,
      interceptErase,
      mergeHighlights,
      touch: textTouch,
      onPendingSelection: (pending) => pendingRef.current?.(pending),
    });
    setTextController(controller);
    // (a layer is filled after it is there, and again when the page is zoomed)
    const observer = new MutationObserver(() => controller.invalidate());
    observer.observe(textLayer, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      controller.destroy();
      setTextController(null);
    };
  }, [view, textLayer, selectionMode, interceptErase, mergeHighlights, textTouch]);
  useImperativeHandle(textControllerRef, () => textController!, [textController]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className={className || undefined}
      data-doodl-layer={pageId}
      style={{
        // Inline, so the overlay is over the page without any stylesheet. The element around it has to be
        // positioned (PdfAnnotationPage is).
        position: "absolute",
        top: offset.top,
        left: offset.left,
        width,
        height,
        zIndex: 20,
        pointerEvents: "none",
        ...style_,
      }}
    >
      {text.editor}
    </div>
  );
}

export default PageAnnotationLayer;
