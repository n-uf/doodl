"use client";

/**
 * ImageAnnotation - draw marks over an image, stored in a coordinate space of
 * its own that does not depend on the display size or the file's resolution.
 *
 * A thin wrapper over `PageAnnotationLayer`: the image is the page. The page's
 * native units are the REFERENCE SIZE of the coordinate space, and the scale is
 * the displayed width over the reference width, so a mark drawn at any display
 * size, zoom or device pixel ratio is saved in space units and sits on the same
 * image feature when the image is shown at another size or resolution.
 *
 * The space is one reference size, with three presets (one code path):
 * - `"relative"` (default): 1000 units wide, 1000 x (natural height / natural
 *   width) high, the same scale on both axes (so circles stay circles);
 * - `"pixels"`: the natural size of the loaded image;
 * - `{ width, height }`: an explicit reference, for example the original's
 *   pixels while a thumbnail is shown.
 * The origin is the image's top left corner (continuous, like Canvas 2D).
 *
 * Layout, in three parts:
 * - the wrapper (the component's box, `width` wide) is positioned and, once the
 *   image is known, as high as the stage;
 * - the SIZER sits in the wrapper's flow, takes the fit width (the wrapper's
 *   width, capped by `maxHeight`, and by the natural width where the parent
 *   shrinks to its content) and is what the ResizeObserver measures. It never
 *   contains the stage, so a zoom cannot feed back into the measure, whatever
 *   the parent does (inline-block, float, flex, table cell);
 * - the STAGE holds the image, the layer and the children. Its size is a whole
 *   number of CSS pixels, the size of the layer's canvas, so the marks cover the
 *   image exactly. With a known image it is out of the flow, `zoom` times the
 *   fit width wide.
 *
 * No new engine code: this file only measures, sizes and rounds what it emits.
 */

import {
  DEFAULT_SHAPE_STYLE,
  type ActivationAnimationType,
  type DoodlOptions,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
  type TextStyle,
} from "@n-uf/doodl";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { warnOnce as warnOnceShared } from "./dev-warn";
import type { PageAnnotationController } from "./page-annotation-controller";
import { PageAnnotationLayer } from "./page-annotation-layer";

/**
 * The coordinate space shapes are stored in: a preset or an explicit
 * reference size.
 */
export type ImageCoordinateSpace =
  | "relative"
  | "pixels"
  | { width: number; height: number };

/** What `ImageAnnotation` reports about its rendered size. */
export interface ImageAnnotationLayout {
  /** CSS pixels per space unit: multiply a coordinate by it to place something on the image. */
  scale: number;
  /** The stage's (image's) width in CSS pixels. */
  width: number;
  /** The stage's (image's) height in CSS pixels. */
  height: number;
  /** The coordinate space in use: its size, in space units (height to 2 decimals). */
  space: { width: number; height: number };
  /** The loaded image's natural size (oriented, density-corrected), as the browser reports it. */
  natural: { width: number; height: number };
  /**
   * The explicit `coordinateSpace` has an aspect ratio more than 1 % off the
   * loaded image's (a replaced or cropped image). Nothing is stretched: marks
   * are placed with one scale by width, and the stored data is never modified.
   */
  aspectMismatch: boolean;
}

export interface ImageAnnotationProps {
  /** The image URL (any `<img src>`: a path, a data URL, a blob URL). */
  src: string;
  /** The `<img>`'s `srcset`: renditions of the SAME picture (see `coordinateSpace`). */
  srcSet?: string;
  /** The `<img>`'s `sizes`. */
  sizes?: string;
  /**
   * Alternative text of the image (required: the marks are not text). An empty
   * string marks the image as decorative.
   */
  alt: string;
  /**
   * The coordinate space of `shapes` and `onShapesChange` (default
   * `"relative"`):
   * - `"relative"`: 1000 units wide and `1000 x height / width` high, the same
   *   scale on both axes, whatever the file's resolution. Stable across
   *   `srcset` renditions, thumbnails and CDN resizes. Strokes and text are in
   *   these units too, so they grow with the image.
   * - `"pixels"`: the natural size of the loaded image. It changes with the
   *   rendition the browser picks (`srcset`), so use it where the file is fixed.
   * - `{ width, height }`: an explicit reference size, for example the
   *   original's pixels while a thumbnail is shown. The scale is the displayed
   *   width over `width`; an image whose aspect differs by more than 1 % is
   *   reported as `aspectMismatch` in `onLayout`.
   *
   * The origin is the image's top-left corner; values are continuous, not pixel
   * indices. EXIF orientation is applied (the space is the image as displayed).
   */
  coordinateSpace?: ImageCoordinateSpace;
  /**
   * Shapes in the coordinate space (see `coordinateSpace`), so a saved file
   * does not depend on how large the image is shown.
   */
  shapes?: DrawShape[];
  /**
   * Called with the shapes in the coordinate space when they change. Numbers
   * of a shape that changed are rounded to 2 decimals; shapes you passed in
   * and did not touch come back as the same objects.
   */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Current tool (default `"select"`) */
  tool?: DrawTool;
  /**
   * Style of new shapes. Its sizes (stroke width, font size) are in space units
   * too, so they scale with the image. (`style` is the CSS of the wrapper, as
   * on `<Doodl>`.)
   */
  shapeStyle?: ShapeStyle;
  /**
   * How strokes behave when the image is shown at another size (default
   * `"image"`):
   * - `"image"`: strokes are ink on the picture, in space units, so they grow
   *   and shrink with the image (down to `minStrokePx`);
   * - `"screen"`: new shapes get `style.screenSpaceStroke`, so their stroke
   *   keeps its width in CSS pixels at any size or zoom (and `strokeWidth` is in
   *   CSS pixels). The flag is stored on each shape, so it travels with the data.
   */
  strokeScaling?: "image" | "screen";
  /**
   * The thinnest a stroke is drawn, in CSS pixels (default 1): a mark that
   * scales down with a small display keeps a visible line. Display only; stored
   * widths are not changed, and a `"screen"` stroke keeps its own width. 0
   * turns the floor off.
   */
  minStrokePx?: number;
  /**
   * The drawing tools that adjust the selection, as of `PageAnnotationLayer`
   * (the core's `selectionAdjustingTools`; default `["rect", "ellipse",
   * "polygon", "text"]`): with one of these active, a press on a selected mark
   * or its handles moves or resizes it instead of drawing. `[]`: every tool
   * always draws.
   */
  selectionAdjustingTools?: DoodlOptions["selectionAdjustingTools"];
  /**
   * Your own cursors for the tools, as of `PageAnnotationLayer` (the core's
   * `cursors`): CSS `cursor` values by tool, or `false` for the browser's own.
   */
  cursors?: DoodlOptions["cursors"];
  /** The text style for new text, as of `PageAnnotationLayer`. */
  textStyle?: Partial<TextStyle>;
  /** Called when the text style for new text changes. */
  onTextStyleChange?: (style: TextStyle) => void;
  /** Called when undo or redo becomes (un)available. */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Selection only: no drawing, editing, dragging or resizing (default false). */
  readOnly?: boolean;
  /** Whether the annotation layer is mounted (default true); the image shows either way. */
  enabled?: boolean;
  /** Allow activation-frame `ping()` animation (default true). */
  enablePing?: boolean;
  /** Default `ping()` animation when `type` is omitted. */
  defaultActivationAnimation?: ActivationAnimationType;
  /**
   * CSS width of the component: a number (px) or any CSS length. Default
   * `"100%"`: the image fits its container's width, keeps its aspect ratio and
   * is redrawn, marks included, when the container is resized. Where the
   * container shrinks to its content (inline-block, float, a table cell) the
   * natural width is the fit.
   */
  width?: number | string;
  /**
   * The image fits within both the available width and this height, keeping its
   * aspect ratio (for tall screenshots): a number (px) or a CSS length such as
   * `"80vh"`. A percentage is not supported (it would refer to the component's
   * own height). Applies once the natural size is known.
   */
  maxHeight?: number | string;
  /**
   * A multiplier on the fitted size, for hosts that zoom (default 1). At 2 the
   * image is twice as wide as the fit; the part beyond the component's box
   * overflows it (the box grows in height only), so put a scrolling container
   * around. The shapes are not changed, they stay in space units.
   */
  zoom?: number;
  /** className of the outer wrapper (looks only). */
  className?: string;
  /** CSS of the outer wrapper (not `position` and `height`, which the component sets). */
  style?: React.CSSProperties;
  /**
   * Content over the image, in the stage's box (CSS pixels, origin at the
   * image's top left; place it with the `scale` that `onLayout` reports), for
   * pins, tooltips and hotspots. It sits above the marks inside a container
   * with `pointer-events: none`, so it never blocks drawing; a child that
   * should take clicks sets `pointer-events: auto` itself.
   */
  children?: React.ReactNode;
  /**
   * Called when the rendered size, the scale, the space or the natural size
   * changes (and once when the layout first exists): `width` and `height` are
   * the stage's CSS pixels.
   */
  onLayout?: (layout: ImageAnnotationLayout) => void;
  /**
   * Accessible name of the annotated image area. The marks are canvas
   * drawing, which assistive technology cannot read; when set, the stage is a
   * `role="group"` with this `aria-label`, so the area is announced.
   */
  annotationsLabel?: string;
  /**
   * Expose the page controller (the layer's, in the coordinate space). Its
   * `getShapes()` returns the same rounded shapes `onShapesChange` emits; the
   * controller's events (`on("shapesChange")`) carry the stored, unrounded
   * values.
   */
  controllerRef?: React.RefObject<PageAnnotationController | null>;
  /** The `<img>`'s `crossOrigin` (needed to read the pixels back, e.g. to export a flattened PNG). */
  crossOrigin?: React.ImgHTMLAttributes<HTMLImageElement>["crossOrigin"];
  /** The `<img>`'s `referrerPolicy`. */
  referrerPolicy?: React.ImgHTMLAttributes<HTMLImageElement>["referrerPolicy"];
  /** The `<img>`'s `loading`. */
  loading?: React.ImgHTMLAttributes<HTMLImageElement>["loading"];
  /** The `<img>`'s `decoding`. */
  decoding?: React.ImgHTMLAttributes<HTMLImageElement>["decoding"];
  /**
   * Called once the image has loaded, with its natural size (and again when
   * another `srcset` rendition loads). An image with no natural size of its own
   * (an SVG without `width` and `height`) reports the size of its `viewBox`
   * when that can be read (a data URL, or a same-origin or CORS-readable URL),
   * else 300 x 150.
   */
  onLoad?: (size: { width: number; height: number }) => void;
  /** Called when the image fails to load. No annotation layer is shown then. */
  onError?: () => void;
}

interface Natural {
  src: string;
  width: number;
  height: number;
  /**
   * Height over width that the page height is made from. A srcset rendition
   * within 0.5 % of the first rendition's keeps the first's, so its rounding
   * does not make the layer start over (a new page size does).
   */
  aspect: number;
}

/** What an image with no natural size is treated as (the CSS default replaced-element size). */
const DEFAULT_SIZE = { width: 300, height: 150 };

/** The relative space is this many units wide. */
const RELATIVE_WIDTH = 1000;

/** Canvas limits of the strictest browsers (Safari's area, Chrome's side). */
const MAX_CANVAS_AREA = 16_000_000;
const MAX_CANVAS_SIDE = 16_384;

/** Aspect ratios further apart than this (relative) are a mismatch. */
const ASPECT_TOLERANCE = 0.01;

/** A srcset rendition whose aspect is this close to the first keeps the first's page height. */
const ASPECT_STABLE = 0.005;

/** A development warning, once per `key`. */
const warnOnce = (key: string, message: string): void =>
  warnOnceShared(key, `ImageAnnotation: ${message}`);

const round2 = (n: number): number => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};

/** Keys whose numbers are not coordinates (angles, styles, metadata, ids). */
const NOT_COORDINATES = new Set(["id", "type", "style", "rotation", "metadata"]);

/** `value` with its numbers rounded to 2 decimals; the same object when nothing changes. */
function roundValue(value: unknown): unknown {
  if (typeof value === "number") return Number.isFinite(value) ? round2(value) : value;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const rounded = roundValue(item);
      if (rounded !== item) changed = true;
      return rounded;
    });
    return changed ? next : value;
  }
  if (value && typeof value === "object") {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const rounded = NOT_COORDINATES.has(key) ? item : roundValue(item);
      if (rounded !== item) changed = true;
      next[key] = rounded;
    }
    return changed ? next : value;
  }
  return value;
}

/** The size of an SVG's `viewBox`, when its source can be read; else null. */
async function readSvgViewBox(
  src: string,
  init?: RequestInit,
): Promise<{ width: number; height: number } | null> {
  try {
    let text: string;
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      const head = src.slice(5, comma);
      const body = src.slice(comma + 1);
      text = head.includes(";base64") ? atob(body) : decodeURIComponent(body);
    } else {
      const response = await fetch(src, init);
      if (!response.ok) return null;
      text = await response.text();
    }
    const svg = new DOMParser().parseFromString(text, "image/svg+xml")
      .documentElement;
    const parts = svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!parts || parts.length !== 4) return null;
    const width = parts[2]!;
    const height = parts[3]!;
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

/** The reference size of the space for a natural size, `aspect` being its height over width. */
function referenceOf(
  space: ImageCoordinateSpace,
  natural: { width: number; height: number },
  aspect: number,
): { width: number; height: number } {
  if (space === "pixels") return { width: natural.width, height: natural.height };
  if (typeof space === "object" && space) {
    if (space.width > 0 && space.height > 0) {
      return { width: space.width, height: space.height };
    }
    warnOnce(
      "bad-space",
      "coordinateSpace needs a positive width and height; using \"relative\".",
    );
  }
  return { width: RELATIVE_WIDTH, height: RELATIVE_WIDTH * aspect };
}

export const ImageAnnotation: React.FC<ImageAnnotationProps> = ({
  src,
  srcSet,
  sizes,
  alt,
  coordinateSpace = "relative",
  shapes,
  onShapesChange,
  tool = "select",
  shapeStyle,
  strokeScaling = "image",
  minStrokePx = 1,
  selectionAdjustingTools,
  cursors,
  textStyle,
  onTextStyleChange,
  onHistoryChange,
  readOnly = false,
  enabled = true,
  enablePing,
  defaultActivationAnimation,
  width = "100%",
  maxHeight,
  zoom = 1,
  className,
  style,
  children,
  onLayout,
  annotationsLabel,
  controllerRef,
  crossOrigin,
  referrerPolicy,
  loading,
  decoding,
  onLoad,
  onError,
}) => {
  const sizerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<Natural | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // The fit width in CSS pixels: the last good measure of the sizer. A measure
  // of 0 (a hidden container) is ignored, so the layer and its state stay.
  const [measured, setMeasured] = useState<number | null>(null);

  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  const onLayoutRef = useRef(onLayout);
  const onShapesChangeRef = useRef(onShapesChange);
  const srcRef = useRef(src);
  const fetchInitRef = useRef<RequestInit>({});
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  onLayoutRef.current = onLayout;
  onShapesChangeRef.current = onShapesChange;
  srcRef.current = src;
  // The same policies as the img's, for the one fetch that reads an SVG's viewBox
  fetchInitRef.current = {
    referrerPolicy,
    credentials: crossOrigin === "use-credentials" ? "include" : undefined,
  };
  // The check that waits for `decode()` (not to start it twice)
  const decodingRef = useRef<string | null>(null);
  // The outcome that was reported: the src and the rendition (`currentSrc`) it
  // was for (the load event and the check of an image that was already
  // complete at mount must not both report it, and a srcset rendition that
  // loads later is a new outcome)
  const settledRef = useRef<string | null>(null);

  const succeed = useCallback(
    (forSrc: string, size: { width: number; height: number }) => {
      setFailedSrc(null);
      setNatural((prev) => {
        if (
          prev &&
          prev.src === forSrc &&
          prev.width === size.width &&
          prev.height === size.height
        ) {
          return prev;
        }
        const own = size.height / size.width;
        const keep =
          prev &&
          prev.src === forSrc &&
          Math.abs(own / prev.aspect - 1) < ASPECT_STABLE;
        return { src: forSrc, ...size, aspect: keep && prev ? prev.aspect : own };
      });
      onLoadRef.current?.(size);
    },
    [],
  );

  const settle = useCallback(
    (
      img: HTMLImageElement,
      forSrc: string,
      event: "load" | "error" | "check",
    ) => {
      const key = `${forSrc}\n${event === "error" ? "error" : img.currentSrc}`;
      if (settledRef.current === key) return;
      if (event === "error") {
        settledRef.current = key;
        setNatural(null);
        setFailedSrc(forSrc);
        onErrorRef.current?.();
        return;
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        settledRef.current = key;
        succeed(forSrc, { width: img.naturalWidth, height: img.naturalHeight });
        return;
      }
      // An already-complete image with no natural size at mount (it settled
      // before React could listen, as in hydration, so its events are gone) is
      // either broken or an SVG without width and height. `decode()` tells them
      // apart: it rejects for a broken image.
      if (event === "check") {
        if (decodingRef.current === key || typeof img.decode !== "function") return;
        decodingRef.current = key;
        img.decode().then(
          () => {
            if (srcRef.current === forSrc) settle(img, forSrc, "load");
          },
          () => {
            if (srcRef.current === forSrc) settle(img, forSrc, "error");
          },
        );
        return;
      }
      // Loaded with no natural size (an SVG without width and height): not an
      // error
      if (event === "load") {
        settledRef.current = key;
        void readSvgViewBox(img.currentSrc || forSrc, fetchInitRef.current).then((box) => {
          if (srcRef.current !== forSrc) return;
          if (!box) {
            warnOnce(
              `sizeless:${forSrc.slice(0, 80)}`,
              `the image has no natural size and no readable viewBox; using ${DEFAULT_SIZE.width} x ${DEFAULT_SIZE.height}.`,
            );
          }
          succeed(forSrc, box ?? DEFAULT_SIZE);
        });
      }
    },
    [succeed],
  );

  // An image that finished loading before React attached its handlers (cached,
  // or loaded before hydration) fires no event we can hear
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete) settle(img, src, "check");
  }, [src, settle]);

  // The fit width: the sizer's content box, first by its layout width and then
  // kept by a ResizeObserver. A hidden box (0) keeps the last good width.
  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (!el) return;
    if (el.clientWidth > 0) setMeasured(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry && entry.contentRect.width > 0) {
        setMeasured(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const failed = failedSrc === src;
  const nat = !failed && natural?.src === src ? natural : null;

  // The image's aspect (height over width) that the page height is made from
  const aspect = nat ? nat.aspect : 1;

  const reference = nat ? referenceOf(coordinateSpace, nat, aspect) : null;
  // The image's extent in space units: the page height. One scale for both
  // axes, so an explicit space of another aspect is never stretched.
  const pageHeight = reference ? reference.width * aspect : 0;
  const aspectMismatch =
    reference !== null &&
    Math.abs(reference.height / reference.width / aspect - 1) > ASPECT_TOLERANCE;

  // Before there is a good measure (the box was hidden from the start): the
  // natural width, capped by a numeric `width` and `maxHeight`
  let fit = measured;
  if (fit === null && nat) {
    fit = nat.width;
    if (typeof width === "number") fit = Math.min(fit, width);
    if (typeof maxHeight === "number") {
      fit = Math.min(fit, (maxHeight * nat.width) / nat.height);
    }
  }

  // The stage is a whole number of CSS pixels, as the layer's canvas is
  // (`round(page * scale)`), so the canvas and the image have the same box.
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  let stage: { width: number; height: number; scale: number } | null = null;
  if (nat && reference && fit !== null && fit > 0) {
    const stageWidth = Math.max(1, Math.round(fit * factor));
    const scale = stageWidth / reference.width;
    const stageHeight = Math.max(1, Math.round(pageHeight * scale));
    stage = { width: stageWidth, height: stageHeight, scale };
  }

  // The canvas buffer must stay inside the browsers' limits (a side, and the
  // area): the pixel ratio it is sized by is the device's, lowered, to a
  // fraction if need be, until it fits (softer marks, never wrong ones). The
  // engine's `maxDevicePixelRatio` does the capping.
  const dpr =
    typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  let effectiveRatio = dpr;
  if (stage) {
    const fits = Math.min(
      MAX_CANVAS_SIDE / stage.width,
      MAX_CANVAS_SIDE / stage.height,
      Math.sqrt(MAX_CANVAS_AREA / (stage.width * stage.height)),
    );
    // rounded down, so the buffer never goes a pixel over
    // (never below 0.001: the engine reads 0 as "no cap")
    if (fits < dpr) effectiveRatio = Math.max(0.001, Math.floor(fits * 1000) / 1000);
  }
  const capped = effectiveRatio < dpr;
  const maxRatio = capped ? effectiveRatio : undefined;

  const stageWidth = stage?.width;
  const stageHeight = stage?.height;
  const stageScale = stage?.scale;
  const spaceWidth = reference?.width;
  const spaceHeight = reference ? round2(reference.height) : undefined;
  const natWidth = nat?.width;
  const natHeight = nat?.height;
  useEffect(() => {
    if (
      stageWidth &&
      stageHeight &&
      stageScale &&
      spaceWidth &&
      spaceHeight &&
      natWidth &&
      natHeight
    ) {
      onLayoutRef.current?.({
        scale: stageScale,
        width: stageWidth,
        height: stageHeight,
        space: { width: spaceWidth, height: spaceHeight },
        natural: { width: natWidth, height: natHeight },
        aspectMismatch,
      });
    }
  }, [
    stageWidth,
    stageHeight,
    stageScale,
    spaceWidth,
    spaceHeight,
    natWidth,
    natHeight,
    aspectMismatch,
  ]);

  useEffect(() => {
    if (!aspectMismatch || !spaceWidth || !spaceHeight || !natWidth || !natHeight) return;
    warnOnce(
      `aspect:${src.slice(0, 80)}:${spaceWidth}x${spaceHeight}:${natWidth}x${natHeight}`,
      `the image is ${natWidth} x ${natHeight} (aspect ${(natHeight / natWidth).toFixed(4)}) but coordinateSpace is ${spaceWidth} x ${spaceHeight} (aspect ${(spaceHeight / spaceWidth).toFixed(4)}). Marks are placed with one scale by width, not stretched, and your data is not changed.`,
    );
  }, [aspectMismatch, src, spaceWidth, spaceHeight, natWidth, natHeight]);

  const canvasW = stageWidth;
  const canvasH = stageHeight;
  useEffect(() => {
    if (!canvasW || !canvasH || maxRatio === undefined) return;
    warnOnce(
      `canvas-cap:${canvasW}x${canvasH}:${dpr}`,
      `a ${canvasW} x ${canvasH} px canvas at device pixel ratio ${dpr} is over the browser canvas limits (${MAX_CANVAS_SIDE} px a side, ${MAX_CANVAS_AREA / 1_000_000} M px); its buffer uses a pixel ratio of ${maxRatio} instead (softer marks, nothing wrong).`,
    );
  }, [canvasW, canvasH, maxRatio, dpr]);

  // What leaves the component is rounded to 2 decimals, for shapes that
  // changed only: the shapes the host passed in come back as the same objects,
  // and a shape is rounded once (the controller keeps its own copy, so the
  // same edited shape comes back as the same rounded object)
  const canonicalRef = useRef(new WeakSet<object>());
  const roundedRef = useRef(new WeakMap<object, DrawShape>());
  if (shapes) for (const shape of shapes) canonicalRef.current.add(shape);
  const toOutput = useCallback((next: DrawShape[]): DrawShape[] => {
    const canonical = canonicalRef.current;
    const rounded = roundedRef.current;
    return next.map((shape) => {
      if (canonical.has(shape)) return shape;
      let result = rounded.get(shape);
      if (!result) {
        result = roundValue(shape) as DrawShape;
        rounded.set(shape, result);
        canonical.add(result);
      }
      return result;
    });
  }, []);
  const handleShapesChange = useCallback(
    (next: DrawShape[]) => onShapesChangeRef.current?.(toOutput(next)),
    [toOutput],
  );

  // The style of new shapes, as the layer is given it (a partial style: the
  // layer sends what is given and the controller merges it, so a style the host
  // set with `controllerRef.current.setStyle` keeps the fields this does not
  // name). With `strokeScaling="screen"` it carries `screenSpaceStroke`, so a
  // shape keeps its stroke width in CSS pixels when the image is zoomed; the
  // flag is stored on the shape. Back to `"image"` it carries `false`, since
  // the controller's style would otherwise keep the `true`; before any
  // `"screen"` the field is left off, so image shapes do not carry it at all.
  const usedScreenRef = useRef(false);
  if (strokeScaling === "screen") usedScreenRef.current = true;
  const newShapeStyle = useMemo<ShapeStyle | undefined>(
    () =>
      strokeScaling === "screen"
        ? { ...shapeStyle, screenSpaceStroke: true }
        : usedScreenRef.current
          ? { ...shapeStyle, screenSpaceStroke: false }
          : shapeStyle,
    [strokeScaling, shapeStyle],
  );
  // A controller starts from this complete style: the engine's initial style
  // replaces its defaults rather than merging into them, so a partial one
  // would leave new shapes with no fill or stroke
  const startStyleRef = useRef<ShapeStyle>(DEFAULT_SHAPE_STYLE);
  startStyleRef.current = { ...DEFAULT_SHAPE_STYLE, ...newShapeStyle };

  // The controller the host gets through `controllerRef` is the layer's, seen
  // through a thin wrapper whose `getShapes` returns what `onShapesChange`
  // emits (rounded), so the two never disagree. Everything else is the
  // controller's own. The layer writes its controller to this ref object.
  const externalRef = useRef(controllerRef);
  externalRef.current = controllerRef;
  const layerControllerRef = useMemo(() => {
    const wrappers = new WeakMap<
      PageAnnotationController,
      PageAnnotationController
    >();
    const expose = (controller: PageAnnotationController) => {
      let wrapper = wrappers.get(controller);
      if (!wrapper) {
        wrapper = new Proxy(controller, {
          get(target, prop) {
            if (prop === "getShapes") return () => toOutput(target.getShapes());
            const value = Reflect.get(target, prop, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
        wrappers.set(controller, wrapper);
      }
      return wrapper;
    };
    let inner: PageAnnotationController | null = null;
    return {
      get current(): PageAnnotationController | null {
        return inner;
      },
      set current(controller: PageAnnotationController | null) {
        inner = controller;
        // a new controller (its own initial style is the partial one): complete it
        if (controller) controller.setStyle(startStyleRef.current);
        const external = externalRef.current;
        if (external) external.current = controller ? expose(controller) : null;
      },
    };
  }, [toOutput]);

  // The sizer's width: the wrapper's, up to `maxHeight` at the image's aspect
  let sizerMaxWidth = "100%";
  if (nat && maxHeight !== undefined && maxHeight !== null) {
    const limit = typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight;
    sizerMaxWidth = `min(100%, calc(${limit} * ${nat.width / nat.height}))`;
  }

  return (
    <div
      className={className}
      data-doodl-image-annotation=""
      style={{
        width,
        ...style,
        position: "relative",
        height: stage ? stage.height : undefined,
      }}
    >
      {/* Measured, never holds the stage. Its inner box gives a shrink-to-fit
          parent the natural width to size itself to (a percentage max-width
          does not count there), whatever the zoom. */}
      <div
        ref={sizerRef}
        aria-hidden="true"
        style={{
          display: "block",
          width: "100%",
          maxWidth: sizerMaxWidth,
          height: 0,
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            width: nat ? nat.width : 0,
            maxWidth: "100%",
            height: 0,
          }}
        />
      </div>
      {failed ? (
        alt === "" ? (
          <div aria-hidden="true" data-doodl-image-error="" />
        ) : (
          <div role="img" aria-label={alt} data-doodl-image-error="">
            {alt}
          </div>
        )
      ) : (
        <div
          data-doodl-image-stage=""
          role={annotationsLabel ? "group" : undefined}
          aria-label={annotationsLabel || undefined}
          style={
            stage
              ? {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: stage.width,
                  height: stage.height,
                }
              : { position: "relative", width: "100%" }
          }
        >
          <img
            ref={imgRef}
            src={src}
            srcSet={srcSet}
            sizes={sizes}
            alt={alt}
            crossOrigin={crossOrigin}
            referrerPolicy={referrerPolicy}
            loading={loading}
            decoding={decoding}
            draggable={false}
            onLoad={(event) => settle(event.currentTarget, src, "load")}
            onError={(event) => settle(event.currentTarget, src, "error")}
            style={{
              display: "block",
              width: "100%",
              height: stage ? "100%" : "auto",
            }}
          />
          {nat && reference && stage ? (
            <PageAnnotationLayer
              pageWidth={reference.width}
              pageHeight={pageHeight}
              scale={stage.scale}
              shapes={shapes}
              onShapesChange={handleShapesChange}
              tool={tool}
              style={newShapeStyle}
              textStyle={textStyle}
              onTextStyleChange={onTextStyleChange}
              onHistoryChange={onHistoryChange}
              readOnly={readOnly}
              enabled={enabled}
              enablePing={enablePing}
              defaultActivationAnimation={defaultActivationAnimation}
              controllerRef={layerControllerRef}
              minStrokePx={minStrokePx}
              selectionAdjustingTools={selectionAdjustingTools}
              cursors={cursors}
              maxDevicePixelRatio={maxRatio}
              // Never pooled: a pooled canvas is sized at the full device ratio
              // first, which a very large canvas may not survive, and whether
              // the stage is capped changes as the container is resized. The
              // pool is for the many pages of a scrolling document; a change of
              // `usePool` would re-attach the canvas and drop undo.
              usePool={false}
            />
          ) : null}
          {stage && children ? (
            <div
              data-doodl-image-children=""
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: stage.width,
                height: stage.height,
                zIndex: 30,
                pointerEvents: "none",
              }}
            >
              {children}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default ImageAnnotation;
