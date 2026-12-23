"use client";

/**
 * The lower part of the open sidebar: the Shapes section (handed in) and, below it, the text under the mark. The two
 * share the box that takes what the rest of the sidebar leaves; sidebar-split.ts says how. Only the text's height is
 * set here, the list takes the rest.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "./icons";
import { CopyButton, cx, TITLE } from "./mark-text-views";
import { placeForText, revealScroll, splitSidebar, TEXT_HEAD, TEXT_PAD } from "./sidebar-split";
import { useEscape } from "./use-escape";
import type { MarkText } from "./use-mark-text";
import { useMediaQuery } from "./use-media-query";

/** The space between the two sections (studio.css `.sbtext.on`). */
const GAP = 14;
/** The soft edge where the list or the text goes on (studio.css `--mt-fade-*`). */
const FADE = 14;
/** A little longer than the divider's move, so the list ends where it should. */
const GLIDE_MS = 320;
/** The margins above and below a row's opened text (studio.css `.xtext`). */
const XTEXT_MARGIN = 10;

interface Sizes {
  /** the box of both sections */
  box: number;
  /** the Shapes heading with its margin; 0 while it is not laid out */
  head: number;
  /** the Shapes section with its whole list, and with three rows */
  list: number;
  listMin: number;
  /** the text section with its whole text */
  text: number;
}

const NONE: Sizes = { box: 0, head: 0, list: 0, listMin: 0, text: 0 };

function readSizes(box: HTMLElement): Sizes {
  const heading = box.querySelector<HTMLElement>(".msec > .sh");
  const content = box.querySelector<HTMLElement>(".mlist-in");
  const words = box.querySelector<HTMLElement>(".sbtext p");
  if (!heading || !content || !words) return NONE;
  const headed = heading.getBoundingClientRect().height;
  const head = headed && headed + parseFloat(getComputedStyle(heading).marginBottom);
  const inner = content.getBoundingClientRect();
  const rows = content.querySelectorAll<HTMLElement>(".xr");
  const third = rows[Math.min(3, rows.length) - 1];
  // three rows as they are with their texts shut: opening a row's text must not move the text under the mark
  let threeRows = inner.height;
  if (third) {
    const end = third.getBoundingClientRect().bottom;
    threeRows = end - inner.top;
    for (const open of content.querySelectorAll<HTMLElement>(".xtext")) {
      const r = open.getBoundingClientRect();
      if (r.top < end - 1) threeRows -= r.height + XTEXT_MARGIN;
    }
  }
  return {
    box: box.clientHeight,
    head,
    list: head + inner.height,
    listMin: head + threeRows,
    text: Math.ceil(TEXT_HEAD + TEXT_PAD + words.getBoundingClientRect().height),
  };
}

function useSizes(box: RefObject<HTMLDivElement | null>): Sizes {
  const [sizes, setSizes] = useState(NONE);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () =>
      setSizes((was) => {
        const now = readSizes(el);
        return (Object.keys(now) as (keyof Sizes)[]).every((k) => now[k] === was[k]) ? was : now;
      });
    const ro = new ResizeObserver(read);
    for (const part of [el, el.querySelector(".msec > .sh"), el.querySelector(".mlist-in"), el.querySelector(".sbtext p")]) if (part) ro.observe(part);
    read();
    return () => ro.disconnect();
  }, [box]);
  return sizes;
}

/** Marks a scroller that goes on above or below, for the soft edges (studio.css `[data-above]`, `[data-below]`). */
function useEdges(box: RefObject<HTMLDivElement | null>, selector: string): void {
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(selector);
    if (!el) return;
    const read = () => {
      el.toggleAttribute("data-above", el.scrollTop > 1);
      el.toggleAttribute("data-below", el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    };
    el.addEventListener("scroll", read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    read();
    return () => {
      el.removeEventListener("scroll", read);
      ro.disconnect();
    };
  }, [box, selector]);
}

/**
 * Keeps the selected shape's row in view: when the selection changes, and when the list gets shorter. It scrolls the
 * list alone, along with the divider.
 */
function useReveal(box: RefObject<HTMLDivElement | null>, selected: string | null, viewport: number): void {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const was = useRef({ selected: null as string | null, viewport: 0 });
  const frame = useRef(0);
  useEffect(() => {
    const before = was.current;
    was.current = { selected, viewport };
    if (selected === null || (selected === before.selected && viewport >= before.viewport)) return;
    const list = box.current?.querySelector<HTMLElement>(".mlist");
    const row = list?.querySelector<HTMLElement>(".xr.on");
    if (!list || !row || viewport <= 0) return;
    const from = list.scrollTop;
    const to = revealScroll({
      rowTop: row.getBoundingClientRect().top - list.getBoundingClientRect().top + from,
      rowHeight: row.getBoundingClientRect().height,
      scrollTop: from,
      viewport,
      content: list.firstElementChild?.getBoundingClientRect().height ?? 0,
      fade: FADE,
    });
    cancelAnimationFrame(frame.current);
    if (to === from) return;
    if (reduced) {
      // the list takes its new height at once
      frame.current = requestAnimationFrame(() => (list.scrollTop = to));
      return;
    }
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / GLIDE_MS);
      list.scrollTop = from + (to - from) * (1 - (1 - t) ** 3);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [box, selected, viewport, reduced]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
}

export function SidebarSplit({
  mark,
  open,
  onRoom,
  selected,
  children,
}: {
  mark: MarkText;
  /** the sidebar is open (not hidden, not a drawer) */
  open: boolean;
  /** told whether there is room for the text here; without, the floating line shows it */
  onRoom: (room: boolean) => void;
  selected: string | null;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false); // stays from mark to mark
  const sizes = useSizes(box);

  const share = { room: sizes.box - GAP, list: sizes.list, listMin: sizes.listMin, text: sizes.text };
  const place = placeForText({ open, head: sizes.head, room: share.room, listMin: share.listMin });
  useLayoutEffect(() => {
    if (place !== null) onRoom(place);
  }, [place, onRoom]);
  const normal = splitSidebar(share).text;
  const wide = splitSidebar({ ...share, expanded: true }).text;
  const on = open && mark.hasText;
  const height = on ? (expanded ? wide : normal) : 0;
  const canExpand = on && wide > normal;
  const cut = height > 0 && height < sizes.text;

  useEdges(box, ".mlist");
  useEdges(box, ".mt-scroll");
  useReveal(box, selected, sizes.box - (height ? height + GAP : 0) - sizes.head);
  useEscape(expanded && canExpand, () => setExpanded(false), { places: () => [more.current?.closest("#sbtext")] });
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [mark.text]);
  const moreLabel = expanded ? "Show less of the text" : "Show more of the text";

  return (
    <div className="sbsplit" ref={box}>
      {children}
      <section className={cx("sbtext", height > 0 && "on", cut && "cut", mark.swapping && "swap")} id="sbtext" aria-label={TITLE} inert={!height} style={{ height }}>
        <div className="sh mt-hd">
          <span className="mt-ttl">
            <span className="mt-name">{TITLE}</span>
            {mark.page !== undefined && <span className="mt-page"> · page {mark.page}</span>}
          </span>
          <button
            type="button"
            ref={more}
            className={cx("mt-b mt-more", expanded && "up", !canExpand && "gone")}
            aria-label={moreLabel}
            title={moreLabel}
            aria-expanded={expanded}
            aria-controls="sbtext-body"
            onClick={() => setExpanded((e) => !e)}
          >
            <Icon name="chevup" />
          </button>
          <CopyButton mark={mark} className="clr" labelled />
        </div>
        <div className="mt-bd">
          <div className="mt-scroll" id="sbtext-body" ref={body}>
            <p>{mark.text}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
