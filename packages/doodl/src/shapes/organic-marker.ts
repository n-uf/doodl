import type { MarkupRenderer } from "../contracts";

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

/** Highlights that look drawn with a marker: `renderConfig: { markupRenderer: organicMarker() }`. */
export const organicMarker: (settings?: OrganicMarkerSettings) => MarkupRenderer = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
