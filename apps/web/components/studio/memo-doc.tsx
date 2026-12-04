"use client";

/** The memo: a white page with the sample text, the Doodl canvas on top, and four resizable corners. */

import { Doodl } from "@n-uf/doodl-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

const MIN_W = 360;
const MAX_W = 1100;
const MIN_H = 420;

/** The sample text (plain, server-rendered): a short office-move memo to mark up. */
function MemoText(): React.ReactElement {
  return (
    <>
      <p className="memo-h">Office move: second floor</p>
      <p className="meta">
        <span>To: Facilities team</span>
        <span>From: Operations</span>
        <span>Subject: Office move</span>
      </p>
      <p>
        This is a sample text layer for trying text markup. Select the marker tool and drag across any words to highlight
        them. Draw shapes to emphasise, and add notes beside anything unclear.
      </p>
      <p>
        The move to the second floor starts on Monday. Please label every box with your name and desk number, and unplug
        your own equipment the evening before.
      </p>
      <p>
        Meeting rooms stay open until Wednesday noon. After that, book rooms from the new floor plan. Tell Operations if
        your new desk is missing a monitor or a chair. Mark the dates you need to confirm, circle the desk numbers and add
        a note beside anything unclear.
      </p>
      <hr />
      <ul className="feat">
        <li>Highlight important passages</li>
        <li>Add annotations and notes</li>
        <li>Draw shapes to emphasise</li>
        <li>Export your marks as JSON</li>
      </ul>
    </>
  );
}

export function MemoDoc({ api, internal }: { api: StudioApi; internal: StudioInternal }): React.ReactElement {
  const { memoSize, setMemoSize } = internal;
  const pageRef = useRef<HTMLElement | null>(null);
  // The page lays itself out in CSS (see studio.css: the text is in flow, the canvas covers it), so the first paint
  // already has its final size. This only reads the box back, to size the canvas buffer.
  const [box, setBox] = useState({ w: 816, h: 560 });
  const [resizing, setResizing] = useState(false);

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

  const onHandleDown = useCallback(
    (corner: string) => (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      setResizing(true);
      const sx = e.clientX;
      const sy = e.clientY;
      const w0 = pageRef.current?.offsetWidth ?? w;
      const h0 = h;
      const sgx = corner.includes("w") ? -1 : 1;
      const sgy = corner.includes("n") ? -1 : 1;
      // the page is centred, so its width changes by twice the pointer travel; it hangs from the top, so its height follows the pointer 1:1
      const avail = Math.max(MIN_W, (internal.deskRef.current?.clientWidth ?? MAX_W) - 40);
      const move = (ev: PointerEvent) => {
        setMemoSize({
          w: Math.max(MIN_W, Math.min(MAX_W, avail, w0 + 2 * sgx * (ev.clientX - sx))),
          h: Math.max(MIN_H, h0 + sgy * (ev.clientY - sy)),
        });
      };
      const up = () => {
        setResizing(false);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    },
    [w, h, setMemoSize, internal.deskRef],
  );

  return (
    <article
      className={"doc" + (resizing ? " rsz" : "")}
      id="memo"
      ref={pageRef}
      hidden={api.doc !== "memo"}
      style={{ width: memoSize ? memoSize.w : undefined, minHeight: Math.max(MIN_H, memoSize?.h ?? 0), padding: 0 }}
    >
      <Doodl
        ref={internal.doodlRef}
        width={w}
        height={h}
        initialTool="select"
        initialStyle={api.style}
        backgroundColor="transparent"
        className="dlcv"
        withTextLayer
        textLayerContent={
          <div className="memo-in" data-text-layer="text-mode">
            <MemoText />
          </div>
        }
        onShapesChange={internal.onMemoShapes}
        onSelectionChange={internal.onMemoSelection}
        onToolChange={internal.onMemoTool}
        onStyleChange={internal.onMemoStyle}
        onHistoryChange={internal.onMemoHistory}
      />
      {(["nw", "ne", "sw", "se"] as const).map((c) => (
        <i key={c} className={`rh rh-${c}${resizing ? " act" : ""}`} style={{ zIndex: 20 }} onPointerDown={onHandleDown(c)} />
      ))}
      <span className="rdim w">{Math.round(w)}px</span>
      <span className="rdim h">{Math.round(h)}px</span>
    </article>
  );
}
