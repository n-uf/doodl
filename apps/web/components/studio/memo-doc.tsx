"use client";

/**
 * The site document: the page's own server-rendered content (the home body, passed in as `siteDoc`) is the text layer,
 * the Doodl canvas covers it. The page lays itself out in CSS, so the first paint already has its final size.
 * Internally still called the memo (doc kind "memo", element id "memo"): it is the studio's text document.
 */

import { Doodl } from "@n-uf/doodl-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  // The site is a long document (about 5 000 px tall at desktop width, more on a phone) under one canvas. A touch
  // device caps a canvas near 16.7 million pixels, so a high-density touch screen draws this one at 1x; desktop
  // browsers (Retina included) keep the sharp 2x buffer. Read once: the option is applied when the canvas is created.
  const [sharp] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return true;
    return !(window.matchMedia("(pointer: coarse)").matches && (window.devicePixelRatio || 1) > 1.4);
  });
  const perf = useMemo(() => ({ rendering: { enableHighDPI: sharp } }), [sharp]);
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
  }, [w, h, doodlRef]);

  return (
    <article
      className="doc site"
      id="memo"
      ref={pageRef}
      hidden={api.doc !== "memo"}
      style={{ padding: 0 }}
      onPointerMove={(e) => {
        // the canvas covers the text, so links and buttons under it get a pointer cursor with the select tool
        pageRef.current?.toggleAttribute("data-over-link", api.tool === "select" && !!controlUnder(e.clientX, e.clientY));
      }}
      onClickCapture={(e) => {
        // with the select tool a click on a link or button of the page goes through the canvas to it
        if (api.tool !== "select" || e.defaultPrevented || !e.isTrusted) return;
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
        performanceConfig={perf}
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
