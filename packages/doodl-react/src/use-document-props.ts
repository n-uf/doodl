"use client";

/**
 * A document's settings from props, and its changes told to props. For a component with several layers of one
 * document, which wants each of them said once; a layer uses them for its own props.
 */

import type {
  BaseShape,
  DocumentSnapshot,
  DoodlDocument,
  RenderConfig,
  SelectionChangeEvent,
  ShapeClickEvent,
  ShapeId,
  ShapeStyle,
  TextStyle,
} from "@n-uf/doodl";
import { useEffect, useLayoutEffect, useRef } from "react";

export interface DocumentSettings {
  /** The document's tool. Left out, its own stays. */
  readonly tool?: string;
  /** Laid over the document's style for new shapes */
  readonly style?: ShapeStyle;
  /** Laid over the document's style for new text. `{ color: undefined }`: new text has the drawing's fill. */
  readonly textStyle?: Partial<TextStyle>;
  /** How the document paints, for instance `{ markupRenderer: organicMarker() }` (default: crisp highlights). Keep the object. */
  readonly renderConfig?: RenderConfig;
}

/**
 * Gives a document its settings, each when the prop itself is another one: what you set on the document since
 * stays. It is done before the browser paints.
 */
export function useDocumentSettings<TShape extends BaseShape>(doc: DoodlDocument<TShape>, { tool, style, textStyle, renderConfig }: DocumentSettings): void {
  useLayoutEffect(() => {
    // (the same tool again would cancel a gesture that is under way)
    if (tool !== undefined && doc.getSnapshot().tool !== tool) doc.setTool(tool);
  }, [doc, tool]);
  // (a style that is written in the JSX is another object with every render)
  const styleKey = JSON.stringify(style);
  useLayoutEffect(() => {
    if (style) doc.setStyle({ ...doc.getSnapshot().style, ...style });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, styleKey]);
  // (a colour that is `undefined` says something, and JSON leaves it out)
  const textStyleKey = JSON.stringify([textStyle, !!textStyle && "color" in textStyle]);
  useLayoutEffect(() => {
    if (textStyle) doc.setTextStyle(textStyle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, textStyleKey]);
  useLayoutEffect(() => {
    if (renderConfig) doc.setRenderConfig(renderConfig);
  }, [doc, renderConfig]);
}

export interface DocumentEventHandlers<TShape extends BaseShape = BaseShape> {
  /** The ids that are selected in the document changed. `event` has them by page, and who changed them (`origin`). */
  readonly onSelectionChange?: (ids: readonly ShapeId[], event: SelectionChangeEvent) => void;
  /** The user clicked a shape whose behavior is `clickable`, also in a read-only view */
  readonly onShapeClick?: (event: ShapeClickEvent<TShape>) => void;
  readonly onToolChange?: (tool: string | null) => void;
  readonly onStyleChange?: (style: ShapeStyle) => void;
  /** The style for new text changed */
  readonly onTextStyleChange?: (style: TextStyle) => void;
  /** What undo and redo can do changed (on the active page, for a document with an undo for each page) */
  readonly onHistoryChange?: (state: DocumentSnapshot["history"]) => void;
}

/** Tells of a document's changes. The handlers can be new functions with every render. */
export function useDocumentEvents<TShape extends BaseShape>(doc: DoodlDocument<TShape>, handlers: DocumentEventHandlers<TShape>): void {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const off = [
      doc.on("selectionChange", (event) => latest.current.onSelectionChange?.(event.ids, event)),
      doc.on("shapeClick", (event) => latest.current.onShapeClick?.(event)),
      doc.on("toolChange", (tool) => latest.current.onToolChange?.(tool)),
      doc.on("styleChange", (style) => latest.current.onStyleChange?.(style)),
      doc.on("textStyleChange", (style) => latest.current.onTextStyleChange?.(style)),
      doc.on("historyChange", (state) => latest.current.onHistoryChange?.(state)),
    ];
    return () => off.forEach((end) => end());
  }, [doc]);
}
