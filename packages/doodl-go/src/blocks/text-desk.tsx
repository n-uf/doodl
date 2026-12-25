"use client";

import { resolveBehavior, type Bounds, type PageView } from "@n-uf/doodl";
import { DoodlCanvas, type AnnotationShape } from "@n-uf/doodl-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type Ref } from "react";
import { normalizeScaledDelta } from "../headless/container-tier";
import type { DoodleGoProps, StudioController, StudioDocument } from "../headless/types";

export interface TextDeskProps extends Pick<DoodleGoProps, "mergeHighlights" | "textContent" | "textPointerPassThrough"> {
  readonly controller: Pick<StudioController, "getDocument" | "mode" | "textTouch">;
  /** Default: in the text mode. A desk that is not open keeps its place, and fades. */
  readonly isOpen?: boolean;
  /** The element that scrolls. */
  readonly scrollRef?: Ref<HTMLDivElement>;
  /** A mark that was just found, in page units. Another `key` plays it again. */
  readonly locatePulse?: (Bounds & { readonly key?: string | number }) | null;
  readonly className?: string;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

const GRID = 40;
const MIN: Size = { width: 320, height: 320 };
const MAX: Size = { width: 1200, height: 2400 };
/** How far from a mark a press still hits it, as in the view. */
const HIT_TOLERANCE = 6;

const CORNERS = [
  { name: "nw", label: "top left", x: -1, y: -1 },
  { name: "ne", label: "top right", x: 1, y: -1 },
  { name: "sw", label: "bottom left", x: -1, y: 1 },
  { name: "se", label: "bottom right", x: 1, y: 1 },
] as const;
type Corner = (typeof CORNERS)[number];

/** A side after its corner has moved by `by`, on the grid. `seen` is its length on screen. One that is not moved stays as it is. */
const resize = (side: keyof Size, size: Size, seen: Size, by: number): number =>
  Math.round(by / GRID) ? Math.min(Math.max(Math.round((seen[side] + by) / GRID) * GRID, MIN[side]), MAX[side]) : size[side];

/**
 * With the select tool and nothing selected, a press where no mark is goes to the text under the canvas, so that its links
 * and buttons work. The layer of the canvas is `inert` meanwhile. (Its `pointer-events` are the text tools' own.)
 */
function usePassThrough(doc: StudioDocument, view: PageView<AnnotationShape> | null, isOn: boolean): void {
  useEffect(() => {
    const layer = view?.canvas.parentElement;
    const box = layer?.parentElement;
    if (!isOn || !view || !layer || !box) return;
    const isIdle = (): boolean => {
      const { tool, readOnly, selection } = doc.getSnapshot();
      return (readOnly || tool === "select") && !selection.ids.length && !doc.hasGesture;
    };
    const isOnMark = ({ clientX: x, clientY: y }: PointerEvent): boolean =>
      doc.schema.findTopmost(doc.getPageSnapshot(view.pageId), view.toPage({ x, y }), {
        tolerance: HIT_TOLERANCE,
        filter: ({ hidden, behavior }) => !hidden && (resolveBehavior(behavior).selectable || resolveBehavior(behavior).clickable),
      }) !== null;
    const update = (event?: PointerEvent): void => void layer.toggleAttribute("inert", isIdle() && !(event && isOnMark(event)));
    /** A finger comes without a move before it, so its press on a mark is already the text's: the canvas gets it all the same. */
    const onDown = (event: PointerEvent): void => {
      if (event.button !== 0 || !layer.hasAttribute("inert") || !isOnMark(event)) return;
      layer.removeAttribute("inert");
      event.preventDefault();
      event.stopPropagation();
      view.canvas.dispatchEvent(new PointerEvent(event.type, event));
      try {
        view.canvas.setPointerCapture(event.pointerId);
      } catch {
        // (an event a script made has no pointer to capture)
      }
    };
    const ends = new AbortController();
    const { signal } = ends;
    box.addEventListener("pointermove", update, { capture: true, passive: true, signal });
    box.addEventListener("pointerdown", onDown, { capture: true, signal });
    // (after the canvas, whose gesture ends with it)
    box.addEventListener("pointerup", update, { signal });
    const unsubscribe = doc.subscribe(() => update());
    update();
    return () => {
      ends.abort();
      unsubscribe();
      layer.removeAttribute("inert");
    };
  }, [doc, view, isOn]);
}

const PARAGRAPHS = [
  "Every page worth keeping has two texts: the one that was printed, and the one that readers left beside it. A line under a sentence, a word in the margin, a circle around a figure that does not add up.",
  "This sheet is for trying that. Take the highlighter and draw it over a phrase; underline what you would quote, strike out what you would cut. Then pick up the pencil and write next to it.",
  "Each mark goes to the margin, in the order one reads. Select it there and the page turns to it; select it here and its note comes into view.",
  "The corners of the sheet move, forty points at a time. The marks stay where you made them.",
] as const;

function DefaultSheet(): ReactElement {
  return (
    <>
      <h2 className="dg-prose-title" style={{ marginBottom: 6, font: "500 30px/1.2 var(--dg-font-serif)" }}>
        Notes in the Margin
      </h2>
      <p className="dg-prose-lead" style={{ marginBottom: 26, fontStyle: "italic", color: "#5f5a52" }}>
        A sheet to read with a pen in hand
      </p>
      {PARAGRAPHS.map((text) => (
        <p key={text} className="dg-prose" style={{ marginBottom: 18 }}>
          {text}
        </p>
      ))}
    </>
  );
}

/** The text mode's sheet of paper: the host's text, and the drawing over it. */
export function TextDesk({
  controller,
  isOpen = controller.mode === "text",
  textContent,
  textPointerPassThrough = "select-idle",
  mergeHighlights,
  scrollRef,
  locatePulse,
  className,
}: TextDeskProps): ReactElement {
  const doc = controller.getDocument("text")!;
  const sheetRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 680, height: 840 });
  const [view, setView] = useState<PageView<AnnotationShape> | null>(null);
  // (our own sheet has nothing to press, so there a drag over nothing selects)
  usePassThrough(doc, view, textPointerPassThrough === "select-idle" && textContent != null);

  const drag = useRef<{ readonly pointerId: number; readonly x: number; readonly y: number; readonly size: Size; readonly seen: Size } | null>(null);
  /** The sheet is narrower than it was made where the desk is, and higher where its text is. */
  const getSeen = (): Size => {
    const { offsetWidth, offsetHeight } = sheetRef.current!;
    return { width: Math.min(size.width, offsetWidth || Infinity), height: Math.max(size.height, offsetHeight) };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0 || drag.current) return;
    const { pointerId, clientX: x, clientY: y, currentTarget } = event;
    drag.current = { pointerId, x, y, size, seen: getSeen() };
    try {
      currentTarget.setPointerCapture(pointerId);
    } catch {
      // (an event a script made has no pointer to capture)
    }
  };
  const onPointerMove = (event: ReactPointerEvent, { x, y }: Corner): void => {
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    const { dx, dy } = normalizeScaledDelta(sheetRef.current!, event.clientX - start.x, event.clientY - start.y);
    setSize({ width: resize("width", start.size, start.seen, x * dx), height: resize("height", start.size, start.seen, y * dy) });
  };
  const onPointerEnd = (event: ReactPointerEvent): void => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };
  /** The arrows move the corner itself, so on the left side of the sheet the left arrow makes it wider. */
  const onKeyDown = (event: KeyboardEvent, { x, y }: Corner): void => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] as [number, number] | undefined;
    if (!direction || event.altKey || event.ctrlKey || event.metaKey) return;
    // (the selected marks would move too)
    event.preventDefault();
    event.stopPropagation();
    const step = GRID * (event.shiftKey ? 2 : 1);
    const [dx, dy] = [x * direction[0] * step, y * direction[1] * step];
    // (the sheet may still be on its way from the step before, so only a text that is higher counts here)
    const height = dy > 0 ? getSeen().height : size.height;
    setSize({ width: resize("width", size, size, dx), height: resize("height", size, { ...size, height }, dy) });
  };

  return (
    <div className={className ? `dg-desk ${className}` : "dg-desk"}>
      <div ref={scrollRef} className="dg-scroll" data-dg-open={isOpen} role="region" aria-label="Sheet" tabIndex={0}>
        <div className="dg-sheet-frame">
          <div
            ref={sheetRef}
            className="dg-paper dg-sheet"
            style={{
              width: size.width,
              minHeight: size.height,
              // The padding is the text layer's, so that the drawing reaches to the edges of the paper.
              padding: 0,
              transition: "background-color var(--dg-mid), width var(--dg-fast) var(--dg-ease), min-height var(--dg-fast) var(--dg-ease)",
            }}
          >
            {/* (its keys are the studio's: `useStudioShortcuts`) */}
            <DoodlCanvas
              doc={doc}
              pageId={doc.pageIds[0] ?? "main"}
              keyboard={false}
              mergeHighlights={mergeHighlights}
              textTouch={controller.textTouch}
              viewRef={setView}
              withTextLayer
              textLayerContent={textContent ?? <DefaultSheet />}
              textLayerClassName="dg-sheet"
              // In the flow, not over it: the paper grows with a long text, and the drawing with the paper.
              textLayerStyle={{ position: "relative", inset: "auto", overflow: "visible", minHeight: size.height, transition: "min-height var(--dg-fast) var(--dg-ease)" }}
            />
            {locatePulse && (
              <div key={locatePulse.key} className="dg-locate" aria-hidden="true" style={{ left: locatePulse.x, top: locatePulse.y, width: locatePulse.width, height: locatePulse.height }} />
            )}
          </div>
          {CORNERS.map((corner) => (
            <button
              key={corner.name}
              type="button"
              className="dg-corner"
              data-dg-corner={corner.name}
              aria-label={`Resize the sheet from its ${corner.label} corner`}
              onPointerDown={onPointerDown}
              onPointerMove={(event) => onPointerMove(event, corner)}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
              onLostPointerCapture={onPointerEnd}
              onKeyDown={(event) => onKeyDown(event, corner)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
