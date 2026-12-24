"use client";

/**
 * The text mode's paper: a frame in the middle of the canvas that is sized by its corners, in steps of the grid.
 */

import React, { useCallback, useState } from "react";
import type { ThemeTokens } from "../tokens/themes";
import { useDrag } from "./use-drag";

export const GRID_SIZE = 40;
const MIN_WIDTH = GRID_SIZE * 8;
const MIN_HEIGHT = GRID_SIZE * 6;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** The frame's box on the canvas. */
export interface TextFrame extends Size {
  readonly left: number;
  readonly top: number;
}

const CORNERS = [
  { name: "top-left", x: -1, y: -1, border: "border-t-2 border-l-2 cursor-nwse-resize" },
  { name: "top-right", x: 1, y: -1, border: "border-t-2 border-r-2 cursor-nesw-resize" },
  { name: "bottom-left", x: -1, y: 1, border: "border-b-2 border-l-2 cursor-nesw-resize" },
  { name: "bottom-right", x: 1, y: 1, border: "border-b-2 border-r-2 cursor-nwse-resize" },
] as const;

/** The frame on a canvas of a size: as large as it was made, and no larger than the canvas leaves room for. */
export function useTextFrame(canvas: Size): { readonly frame: TextFrame; readonly beginResize: (corner: (typeof CORNERS)[number], event: React.MouseEvent) => void } {
  const [wanted, setWanted] = useState<Size>({ width: 800, height: 560 });
  const { begin } = useDrag();
  const maxWidth = canvas.width - GRID_SIZE * 2;
  const maxHeight = canvas.height - GRID_SIZE * 2;
  const width = Math.min(wanted.width, maxWidth);
  const height = Math.min(wanted.height, maxHeight);

  const beginResize = useCallback(
    ({ x, y }: (typeof CORNERS)[number], event: React.MouseEvent) => {
      const snap = (length: number, min: number, max: number): number =>
        Math.max(min, Math.min(Math.round(length / GRID_SIZE) * GRID_SIZE, max));
      begin(event, (dx, dy) =>
        setWanted({ width: snap(width + x * dx, MIN_WIDTH, maxWidth), height: snap(height + y * dy, MIN_HEIGHT, maxHeight) })
      );
    },
    [begin, width, height, maxWidth, maxHeight]
  );

  return {
    frame: { left: (canvas.width - width) / 2, top: (canvas.height - height) / 2, width, height },
    beginResize,
  };
}

/** The corners to size the frame by, and its measures. Over the canvas. */
export function TextFrameHandles({
  frame: { left, top, width, height },
  beginResize,
  tokens: t,
  accent,
}: {
  frame: TextFrame;
  beginResize: ReturnType<typeof useTextFrame>["beginResize"];
  tokens: ThemeTokens;
  accent: { border: string };
}): React.ReactElement {
  return (
    <>
      {CORNERS.map((corner) => (
        <div
          key={corner.name}
          className={`absolute w-4 h-4 ${corner.border} ${accent.border} hover:border-amber-400 transition-colors`}
          style={{ left: (corner.x < 0 ? left : left + width) - 8, top: (corner.y < 0 ? top : top + height) - 8, zIndex: 50 }}
          onMouseDown={(event) => beginResize(corner, event)}
        />
      ))}
      <div
        className={`absolute text-[8px] ${t.textDimmer} tracking-wider pointer-events-none`}
        style={{ left: left + width / 2, top: top - 20, transform: "translateX(-50%)" }}
      >
        {width}px
      </div>
      <div
        className={`absolute text-[8px] ${t.textDimmer} tracking-wider pointer-events-none`}
        style={{ left: left - 32, top: top + height / 2, transform: "translateY(-50%) rotate(-90deg)" }}
      >
        {height}px
      </div>
    </>
  );
}
