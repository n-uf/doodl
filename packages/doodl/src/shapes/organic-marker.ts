import type { Bounds, MarkupRenderer } from "../contracts";
import { toBox, unionBounds } from "../kernel/geometry";
import type { SvgCanvas } from "./common/built-in";
import type { PathSink } from "./common/metrics";
import { paint } from "./common/paint";

/** How the strokes of `organicMarker` look. */
export interface OrganicMarkerSettings {
  /** Segments of a wavy edge, 2 to 20 (default 8). */
  readonly edgeSegments?: number;
  /** How far an edge waves, in page units (default 1.5). */
  readonly waveAmplitude?: number;
  /** How much the ends narrow, 0 to 1 (default 0.3). */
  readonly endTaper?: number;
  /** Radius of the ends as a part of the height, 0 to 1 (default 0.4). */
  readonly capsuleRatio?: number;
  readonly glowOpacity?: number;
  readonly mainOpacity?: number;
  readonly centerOpacity?: number;
  readonly glowExpand?: number;
  readonly centerInset?: number;
}

/** A number from 0 to 1 that looks random and is the same each time, so a mark does not flicker. */
function noise(seed: number, step: number): number {
  const value = Math.sin(seed + step * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

/** Highlights that look drawn with a marker: `renderConfig: { markupRenderer: organicMarker() }`. */
export const organicMarker: (settings?: OrganicMarkerSettings) => MarkupRenderer = ({
  edgeSegments = 8,
  waveAmplitude = 1.5,
  endTaper = 0.3,
  capsuleRatio = 0.4,
  glowOpacity = 0.3,
  mainOpacity = 0.8,
  centerOpacity = 0.5,
  glowExpand = 1,
  centerInset = 0.15,
} = {}) => {
  const segments = Math.min(Math.max(Math.round(edgeSegments), 2), 20);

  /** One stroke of the marker over a box. `wave`: how much of the settings' unevenness it has. */
  const trace = (path: PathSink, { x, y, width, height }: Bounds, seed: number, wave: number): void => {
    const right = x + width;
    const bottom = y + height;
    const cap = Math.min(height * capsuleRatio, width * 0.2, 6);
    const taper = height * endTaper * wave;
    const edge = (from: number, to: number, base: number, edgeSeed: number): void => {
      for (let i = 1; i <= segments; i++) {
        // (it waves most in the middle)
        const swing = waveAmplitude * wave * Math.sin((i / segments) * Math.PI) * (noise(edgeSeed, i) * 2 - 1);
        path.lineTo(from + ((to - from) * i) / segments, base + swing + taper * 0.3 * (noise(edgeSeed, i + 100) - 0.5));
      }
    };
    const start = y + taper * noise(seed, 0);
    path.moveTo(x + cap, start);
    edge(x + cap, right - cap, y, seed + 1);
    const rightTaper = taper * noise(seed, 2);
    path.quadraticCurveTo(right + cap * 0.3, y + rightTaper, right, y + height / 2);
    path.quadraticCurveTo(right + cap * 0.3, bottom - rightTaper, right - cap, bottom - taper * noise(seed, 3));
    edge(right - cap, x + cap, bottom, seed + 4);
    const leftTaper = taper * noise(seed, 5);
    path.quadraticCurveTo(x - cap * 0.3, bottom - leftTaper, x, y + height / 2);
    path.quadraticCurveTo(x - cap * 0.3, y + leftTaper, x + cap, start);
    path.closePath();
  };

  // A soft edge, the stroke, and its darker middle. Each keeps the path of a markup by its list of boxes, which
  // stays the same object when the markup is only given another colour, and goes when the markup does.
  const layers = [
    { opacity: glowOpacity, wave: 0.5, grow: (): readonly [number, number] => [glowExpand, glowExpand] },
    { opacity: mainOpacity, wave: 1, grow: (): readonly [number, number] => [0, 0] },
    {
      opacity: centerOpacity,
      wave: 0.3,
      grow(height: number): readonly [number, number] {
        const inset = Math.min(2, height * centerInset);
        return [-inset / 2, -inset];
      },
    },
  ].map((layer) => ({ ...layer, paths: new WeakMap<object, Path2D>() }));

  return (ctx, { rects, style }, view) => {
    const box = toBox(unionBounds(rects) ?? { x: 0, y: 0, width: 0, height: 0 });
    const { fillOpacity = 0.4 } = style;
    // (a server may have no `Path2D`)
    const hasPaths = typeof Path2D === "function" && (ctx as Partial<SvgCanvas>).isSvg !== true;
    // Glass has one opacity, whatever a layer's is: one on the other, the three would not let the text through.
    const shown = view.styleMode === "glass" ? layers.slice(1, 2) : layers;
    shown.forEach(({ opacity, wave, grow, paths }, layer) => {
      const draw = (path: PathSink): void =>
        rects.forEach((rect, i) => {
          if (rect.width < 2 || rect.height < 2) return;
          const [dx, dy] = grow(rect.height);
          const seed = rect.x * 1000 + rect.y * 100 + rect.width + i;
          trace(path, { x: rect.x - dx, y: rect.y - dy, width: rect.width + 2 * dx, height: rect.height + 2 * dy }, seed, wave);
        });
      let path = paths.get(rects);
      if (hasPaths && !path) {
        path = new Path2D();
        draw(path);
        paths.set(rects, path);
      }
      // (the outline goes on top, once)
      paint(ctx, { ...style, fillOpacity: fillOpacity * opacity, outline: layer === shown.length - 1 ? style.outline : undefined }, view, box, (pen) =>
        pen.fill(() => {
          if (!hasPaths) return draw(ctx);
          ctx.fill(path!);
          return true;
        })
      );
    });
  };
};
