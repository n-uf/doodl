"use client";

/**
 * A view of `@n-uf/doodl` for as long as a component has its canvas.
 */

import { mountView, type BaseShape, type DoodlDocument, type PageView, type PageViewOptions } from "@n-uf/doodl";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface UsePageViewOptions extends PageViewOptions {
  /** The canvas's size in CSS pixels. Left out, the canvas keeps the size it has. */
  readonly width?: number;
  readonly height?: number;
}

/** A canvas, and what to do with it when the view is gone. */
export interface AttachedCanvas {
  readonly canvas: HTMLCanvasElement;
  detach?(): void;
}

/** All that a view can take while it is there, without the calls: those are always the latest. */
function settingsOf({ pageId: _pageId, onBeforePress: _press, onEditText: _edit, ...settings }: UsePageViewOptions) {
  return settings;
}

function applySettings<TShape extends BaseShape>(view: PageView<TShape>, options: UsePageViewOptions): void {
  const { width, height, scale = 1, offset = { x: 0, y: 0 }, ...rest } = settingsOf(options);
  const { readOnly, boundsPolicy, touch, selectionAdjustingTools, cursors, backgroundColor, maxDpr, minStrokePx } = rest;
  view.setOptions({ readOnly, boundsPolicy, touch, selectionAdjustingTools, cursors, backgroundColor, maxDpr, minStrokePx });
  view.setTransform({ scale, offset });
  // (last: it paints at once, so a new size and the new pixel ratio that fits it are one write of the buffer)
  if (width !== undefined && height !== undefined) view.resize({ width, height });
}

/**
 * Mounts a view on the canvas `attach` gives, and again when `key` changes. (Internal: `usePageView` has the
 * canvas of a ref.)
 */
export function useAttachedView<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  options: UsePageViewOptions,
  attach: () => AttachedCanvas | null,
  key: unknown
): PageView<TShape> | null {
  const [view, setView] = useState<PageView<TShape> | null>(null);
  const { pageId } = options;
  // (compared by what they say, so a list or an object written in the JSX is not new with every render)
  const settings = JSON.stringify(settingsOf(options));
  const latest = useRef({ options, attach });
  /** The settings the view has. */
  const applied = useRef("");

  useLayoutEffect(() => {
    latest.current = { options, attach };
  });

  useLayoutEffect(() => {
    const attached = latest.current.attach();
    if (!attached) return;
    const next = mountView(doc, attached.canvas, {
      pageId,
      onBeforePress: (event, point) => latest.current.options.onBeforePress?.(event, point),
      onEditText: (target) => latest.current.options.onEditText?.(target),
    });
    applySettings(next, latest.current.options);
    applied.current = JSON.stringify(settingsOf(latest.current.options));
    setView(next);
    return () => {
      next.destroy();
      attached.detach?.();
      setView(null);
    };
  }, [doc, pageId, key]);

  useLayoutEffect(() => {
    if (!view || applied.current === settings) return;
    applied.current = settings;
    applySettings(view, latest.current.options);
  }, [view, settings]);

  return view;
}

/**
 * Shows a page of a document on a canvas of your own. Every option can change while the view is there: the
 * selection, the undo and a gesture that is under way stay. `null` until the canvas is mounted.
 *
 * ```tsx
 * const canvasRef = useRef<HTMLCanvasElement>(null);
 * usePageView(doc, canvasRef, { pageId: "1", scale: 1.5, width: 900, height: 1200 });
 * return <canvas ref={canvasRef} />;
 * ```
 */
export function usePageView<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  options: UsePageViewOptions = {}
): PageView<TShape> | null {
  return useAttachedView(doc, options, () => canvasRef.current && { canvas: canvasRef.current }, canvasRef);
}
