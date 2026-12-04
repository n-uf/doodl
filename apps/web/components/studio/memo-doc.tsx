"use client";

/**
 * The site document: the page's own server-rendered content (the home body, passed in as `siteDoc`) is the text layer,
 * the Doodl canvas covers it. The page lays itself out in CSS, so the first paint already has its final size.
 * Internally still called the memo (doc kind "memo", element id "memo"): it is the studio's text document.
 */

import { Doodl } from "@n-uf/doodl-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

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
  // million pixels (a phone at 3x needs about 29 million) and the canvas would also take every touch away from
  // scrolling, so on a device whose main pointer is a finger the document is read-only: it is not covered by a canvas
  // (CSS, data-readonly) and the canvas is left at its default size. Marking on a touch screen works in the PDF.
  const [touch, setTouch] = useState(false);
  useLayoutEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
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

  // The Doodl component sizes its canvas buffer once, from the canvas element's own default (300x150), so
  // the buffer is sized here whenever the page box changes. The instance shows up on the ref after the
  // component's first re-render, hence the retry (the style nudge below triggers that re-render).
  const doodlRef = internal.doodlRef;
  useEffect(() => {
    if (touch) return; // read-only on a touch screen: no big buffer
    let tries = 0;
    let raf = 0;
    let timer = 0;
    const apply = () => {
      const d = doodlRef.current?.doodl;
      if (d) d.setDimensions(w, h);
      else {
        doodlRef.current?.setStyle({});
        // never give up while mounted: an unsized buffer would clamp input to the 300x150 default
        if (tries++ < 60) raf = requestAnimationFrame(apply);
        else timer = window.setTimeout(apply, 250);
      }
    };
    apply();
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [w, h, doodlRef, touch]);

  // A click goes through the canvas to a link or button of the page only when it was a plain click: the pointer
  // stayed put and the selection did not change (a drag that moves a shape, a marquee, or a click that selects a
  // mark must not follow the link under the release point).
  const press = useRef<{ x: number; y: number; sel: string } | null>(null);
  const selection = () => (doodlRef.current?.selectedIds ?? []).join(",");

  return (
    <article
      className="doc site"
      id="memo"
      ref={pageRef}
      hidden={api.doc !== "memo"}
      data-readonly={touch ? "" : undefined}      style={{ padding: 0 }}
      onPointerDownCapture={(e) => {
        press.current = { x: e.clientX, y: e.clientY, sel: selection() };
      }}
      onPointerMove={(e) => {
        // the canvas covers the text, so links and buttons under it get a pointer cursor with the select tool
        pageRef.current?.toggleAttribute("data-over-link", api.tool === "select" && !!controlUnder(e.clientX, e.clientY));
      }}
      onPointerLeave={() => pageRef.current?.removeAttribute("data-over-link")}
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
      <Doodl
        ref={internal.doodlRef}
        width={w}
        height={h}
        readOnly={touch}
        initialTool="select"
        initialStyle={api.style}
        backgroundColor="transparent"
        className="dlcv"
        withTextLayer
        textLayerContent={
          <div className="memo-in" data-text-layer="text-mode">
            {siteDoc}
          </div>
        }
        onShapesChange={internal.onMemoShapes}
        onSelectionChange={internal.onMemoSelection}
        onToolChange={internal.onMemoTool}
        onStyleChange={internal.onMemoStyle}
        onHistoryChange={internal.onMemoHistory}
      />
    </article>
  );
}
