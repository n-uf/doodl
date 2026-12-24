"use client";

/**
 * The site document: the page's own server-rendered content (the home body, passed in as `siteDoc`) is the text layer,
 * the Doodl canvas covers it. The page lays itself out in CSS, so the first paint already has its final size.
 * Internally still called the memo (doc kind "memo", element id "memo"): it is the studio's text document.
 */

import type { Bounds } from "@n-uf/doodl";
import { annotationSchema, DoodlCanvas } from "@n-uf/doodl-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

/** The most pixels one canvas gets on a touch screen (a phone's limit is about 16.7 million; the rest is margin). */
const TOUCH_CANVAS_PIXELS = 14_000_000;
/** The canvas hears Escape; undo, redo and delete are the studio's, and the arrows stay the page's. */
const KEYS = { commands: ["escape"] as const };
/** How near a mark the pointer counts as over it, and above and below a selection, where its turning handle is. */
const NEAR = 10;
const HANDLE_REACH = 40;

const holds = (b: Bounds, x: number, y: number, reachY = NEAR) =>
  x >= b.x - NEAR && x <= b.x + b.width + NEAR && y >= b.y - reachY && y <= b.y + b.height + reachY;

/** The link, button or disclosure of the page's own text under a point (the canvas above it does not count). */
function controlUnder(x: number, y: number): HTMLElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.tagName === "CANVAS") continue;
    const c = el.closest<HTMLElement>("#memo .memo-in a[href], #memo .memo-in button:not(:disabled), #memo .memo-in summary");
    if (c) return c;
    if (el.closest("#memo .memo-in")) return null; // plain text: it is the page, not a control
  }
  return null;
}

export function MemoDoc({
  api,
  internal,
  siteDoc,
}: {
  api: StudioApi;
  internal: StudioInternal;
  siteDoc: React.ReactNode;
}): React.ReactElement {
  const pageRef = useRef<HTMLElement | null>(null);
  // The site is a long document (5 000 to 9 000 px tall) under one canvas. A touch screen caps a canvas near 16.7
  // million pixels (a phone at 3x would need about 29 million), so on a device that has a finger the
  // buffer's pixel ratio is capped so the whole canvas stays under TOUCH_CANVAS_PIXELS (a phone-wide page keeps 2x).
  // The finger still scrolls the document: the core sets `touch-action` per tool (the Select tool on empty space pans
  // and pinches, a drawing tool or a gesture on a mark takes the touch).
  const [touch, setTouch] = useState(false);
  useLayoutEffect(() => {
    // any-pointer, not pointer: the limit belongs to the browser, and an iPad with a trackpad reports a fine main pointer
    const mq = window.matchMedia("(any-pointer: coarse)");
    const read = () => setTouch(mq.matches);
    read();
    mq.addEventListener("change", read); // a convertible switching to tablet mode
    return () => mq.removeEventListener("change", read);
  }, []);
  // This only reads the page box back, to size the canvas buffer.
  const [box, setBox] = useState({ w: 1000, h: 1400 });

  useEffect(() => {
    const frame = pageRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (!frame) return;
    const measure = () => {
      const w = frame.offsetWidth;
      const h = frame.offsetHeight;
      if (w > 0 && h > 0) setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    return () => ro.disconnect();
  }, []);

  const { w, h } = box;

  // <DoodlCanvas width height> sizes the canvas buffer, so the page box measured above is passed down.
  const marks = internal.memoDoc;
  const maxRatio = touch ? Math.min(2, Math.sqrt(TOUCH_CANVAS_PIXELS / (w * h))) : undefined;

  // A click goes through the canvas to a link or button of the page only when it was a plain click: the pointer
  // stayed put and the selection did not change (a drag that moves a shape, a marquee, or a click that selects a
  // mark must not follow the link under the release point).
  const press = useRef<{ x: number; y: number; sel: string } | null>(null);
  const selection = () => marks.getSelection().ids.join(",");

  return (
    <article
      className="doc site"
      id="memo"
      ref={pageRef}
      hidden={api.doc !== "memo"}
      style={{ padding: 0 }}
      onPointerDownCapture={(e) => {
        press.current = { x: e.clientX, y: e.clientY, sel: selection() };
        // the canvas lets the pointer through where no mark lies, so a press there must still deselect (as a click on
        // an empty canvas does)
        if (pageRef.current?.hasAttribute("data-pass")) marks.clearSelection();
      }}
      data-tool={api.tool}
      onPointerMove={(e) => {
        const page = pageRef.current;
        if (!page) return;
        const select = api.tool === "select";
        // With the Select tool the page's text is selectable and its links work wherever no mark lies: the canvas lets
        // the pointer through there (it keeps it over a mark, so marks still select, move and resize).
        const cv = page.querySelector("canvas");
        let overMark = false;
        if (select && cv) {
          const r = cv.getBoundingClientRect();
          const x = e.clientX - r.left;
          const y = e.clientY - r.top;
          const shapes = marks.getPageSnapshot("main");
          const picked = marks.getSelection().ids;
          const frame = annotationSchema.combinedBounds(shapes.filter((sh) => picked.includes(sh.id)));
          overMark = shapes.some((sh) => holds(annotationSchema.bounds(sh), x, y)) || (!!frame && holds(frame, x, y, HANDLE_REACH));
        }
        page.toggleAttribute("data-pass", select && !overMark);
        // the canvas covers the text, so links and buttons under it get a pointer cursor with the select tool
        page.toggleAttribute("data-over-link", select && !!controlUnder(e.clientX, e.clientY));
      }}
      onPointerLeave={() => {
        pageRef.current?.removeAttribute("data-over-link");
        pageRef.current?.removeAttribute("data-pass");
      }}
      onClickCapture={(e) => {
        const p = press.current;
        press.current = null;
        // trusted, real pointer clicks only (a keyboard-activated link reports a click at 0,0 and needs no help)
        if (api.tool !== "select" || e.defaultPrevented || !e.isTrusted || e.detail === 0 || !p) return;
        if ((e.target as Element).tagName !== "CANVAS") return;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 4 || selection() !== p.sel) return;
        const control = controlUnder(e.clientX, e.clientY);
        if (!control) return;
        e.stopPropagation();
        e.preventDefault();
        control.click();
      }}
    >
      <DoodlCanvas
        ref={internal.doodlRef}
        doc={marks}
        width={w}
        height={h}
        maxDpr={maxRatio}
        // a canvas of its own: the pool is for the pages of a list, and would keep one this large after the page is left
        usePool={false}
        textTouch
        keyboard={KEYS}
        backgroundColor="transparent"
        className="dlcv"
        withTextLayer
        textLayerContent={
          <div className="memo-in" data-text-layer="text-mode">
            {siteDoc}
          </div>
        }
      />
    </article>
  );
}
