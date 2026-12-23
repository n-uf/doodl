"use client";

/**
 * The text under the mark where there is no open sidebar: here the line that floats at the bottom of the document, in
 * phone-panel.tsx the phone's bottom panel, in sidebar-text.tsx the sidebar's section. One place shows at a time.
 */

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Icon } from "./icons";
import { endRoom } from "./mark-nav";
import { useExpand, useHeight, type MarkText } from "./use-mark-text";

export const TITLE = "Text under the mark";
/** The floating line closed (studio.css `.mline-bar`) and the padding of its text. */
const LINE_H = 38;
const LINE_PAD = 20;
/** The most of the document area the opened line takes (studio.css). */
const LINE_MAX = 0.45;

export const cx = (...names: (string | false)[]) => names.filter(Boolean).join(" ");

export function CopyButton({ mark, className, labelled }: { mark: MarkText; className: string; labelled?: boolean }) {
  return (
    <button
      type="button"
      className={cx("mt-cp", className, mark.copied && "done")}
      aria-label="Copy the text"
      title="Copy the text"
      disabled={!mark.canCopy}
      onClick={mark.copy}
    >
      <span className="mt-stack">
        <span className="no">
          <Icon name="copy" />
        </span>
        <span className="ok">
          <Icon name="check" />
        </span>
      </span>
      {labelled && (
        <span className="mt-stack">
          <span className="no">Copy</span>
          <span className="ok">Copied</span>
        </span>
      )}
    </button>
  );
}

/** Tells the toast how far the opened text reaches above its closed place (studio.css `--mt-lift`). */
export function useLift(from: RefObject<HTMLElement | null>, lift: () => number, deps: unknown[]) {
  useLayoutEffect(() => {
    const root = from.current?.closest<HTMLElement>("#studio");
    if (!root) return;
    root.style.setProperty("--mt-lift", `${Math.max(0, Math.round(lift()))}px`);
    return () => {
      root.style.removeProperty("--mt-lift");
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Writes the room at the document's end on the studio root; `was` holds the room written last. */
function setEndRoom(root: HTMLElement, coverTop: number | null, was: { current: number }) {
  const desk = root.querySelector<HTMLElement>("#desk");
  if (!desk?.parentElement) return;
  // the desk fills the card, and the card's box stays true while the phone view scales the desk back
  const room = coverTop === null ? 0 : endRoom(desk.parentElement.getBoundingClientRect().bottom, coverTop);
  if (room === was.current) return;
  root.toggleAttribute("data-room-eases", room < was.current);
  was.current = room;
  root.style.setProperty("--end-room", `${room}px`);
}

/**
 * Keeps the room at the document's end equal to what covers the desk (studio.css `--end-room`, the stage's end and the
 * desk's scroll padding). `coverTop` says where the cover will start, in the window, or `null` for none. The room grows at
 * once, which moves nothing; it shrinks along with the cover, so a page scrolled to its end settles with it.
 */
export function useEndRoom(from: RefObject<HTMLElement | null>, coverTop: () => number | null, deps: unknown[]) {
  const latest = useRef(coverTop);
  const room = useRef(0);
  useLayoutEffect(() => {
    latest.current = coverTop;
    const root = from.current?.closest<HTMLElement>("#studio");
    if (root) setEndRoom(root, coverTop(), room);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  // the window or the card changes size (a layout effect: on a turn the cover that leaves is done before the next one says
  // where it starts)
  useLayoutEffect(() => {
    const root = from.current?.closest<HTMLElement>("#studio");
    const desk = root?.querySelector<HTMLElement>("#desk");
    if (!root || !desk) return;
    const ro = new ResizeObserver(() => setEndRoom(root, latest.current(), room));
    ro.observe(desk);
    return () => {
      ro.disconnect();
      // only what this cover wrote: the other one (phone panel, floating line) may be taking over
      if (!room.current) return;
      room.current = 0;
      root.style.removeProperty("--end-room");
      root.removeAttribute("data-room-eases");
    };
  }, [from]);
}

/** One line at the bottom of the document, which opens upwards to the whole text. */
export function MarkLine({ mark, on }: { mark: MarkText; on: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { up, moving, toggle } = useExpand(on, button, { inside: wrap });
  const [measure, height] = useHeight();
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [mark.text, up]);
  /** the height the line has once it has finished opening or closing */
  const barHeight = () => (up ? Math.min(height + LINE_PAD, (wrap.current?.clientHeight ?? 0) * LINE_MAX) : LINE_H);
  useLift(wrap, () => barHeight() - LINE_H, [up, height]);
  useEndRoom(wrap, () => (on && wrap.current ? wrap.current.getBoundingClientRect().bottom - barHeight() : null), [on, up, height]);

  return (
    <div className="mline" ref={wrap}>
      <div
        className={cx("mline-bar", on && "on", up && "up", mark.swapping && "swap")}
        id="mline"
        role="group"
        aria-label={TITLE}
        inert={!on}
        style={{ "--mt-h": `${height}px` } as CSSProperties}
      >
        {/* a click on the closed text opens it too; the button beside it is the control with a name */}
        <div
          className={cx("mline-bx", !up && !moving && "clamp", up && !moving && "still")}
          id="mline-text"
          ref={box}
          tabIndex={up ? 0 : undefined}
          onClick={up ? undefined : toggle}
        >
          <p ref={measure}>
            {mark.page !== undefined && <span className="mt-pg">p. {mark.page} </span>}
            {mark.text}
          </p>
        </div>
        <button
          type="button"
          ref={button}
          className="mt-b mline-cv"
          aria-label={up ? "Show one line" : "Show the whole text"}
          title={up ? "Show one line" : "Show the whole text"}
          aria-expanded={up}
          aria-controls="mline-text"
          onClick={toggle}
        >
          <Icon name="chevup" />
        </button>
        <CopyButton mark={mark} className="mt-b" />
      </div>
    </div>
  );
}
