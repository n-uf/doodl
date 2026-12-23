"use client";

/**
 * The phone itself: the caption and the site in a phone frame (@n-uf/phone-sim). Loaded on the first opening of the
 * phone view (studio.tsx imports it lazily) and kept from then on. The frame's page is the site with a marker query
 * (lib/preview-frame.ts); it has the same origin, so Escape is listened for inside it.
 */

import "@n-uf/phone-sim/styles.css";
import { PhoneSim } from "@n-uf/phone-sim/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PREVIEW_FRAME_NAME, PREVIEW_FRAME_SRC } from "@/lib/preview-frame";
import { ABOVE_FRAMED } from "./phone-view";
import { PHONE_SIM_URL, PHONE_VIEW_COPY } from "./phone-view-copy";

/** A page that never says it is ready is shown anyway, this long after it loaded. */
const READY_FALLBACK_MS = 2500;

/** Escape in the framed page leaves the view, unless something in there used the key first. */
function listenForEscape(win: Window, leave: () => void): () => void {
  let above = false;
  const before = (e: KeyboardEvent) => {
    if (e.key === "Escape") above = !!win.document.querySelector(ABOVE_FRAMED);
  };
  const after = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing || above) return;
    if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    // one turn later: listeners added after this one have had the key too
    win.setTimeout(() => {
      if (!e.defaultPrevented) leave();
    }, 0);
  };
  win.addEventListener("keydown", before, true);
  win.addEventListener("keydown", after);
  return () => {
    win.removeEventListener("keydown", before, true);
    win.removeEventListener("keydown", after);
  };
}

export function PhoneStage({ on, onEscape }: { on: boolean; onEscape: () => void }) {
  // the first opening: one painted frame in the closed state, so the phone rises instead of appearing
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setPainted(true));
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  const unlisten = useRef<() => void>(() => {});
  const fallback = useRef<number | null>(null);
  useEffect(
    () => () => {
      unlisten.current();
      if (fallback.current !== null) window.clearTimeout(fallback.current);
    },
    [],
  );
  // every load is a new window: a reload or a link followed inside the frame
  const onLoad = useCallback((e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frame = e.currentTarget;
    unlisten.current();
    const win = frame.contentWindow;
    if (win) unlisten.current = listenForEscape(win, () => escape.current());
    if (fallback.current !== null) window.clearTimeout(fallback.current);
    fallback.current = window.setTimeout(() => frame.setAttribute("data-ready", ""), READY_FALLBACK_MS);
  }, []);

  return (
    <div className={on && painted ? "pv-stage on" : "pv-stage"}>
      <div className="pv-cap">
        <b>{PHONE_VIEW_COPY.captionTitle}</b>
        <span>{PHONE_VIEW_COPY.captionText}</span>
        <a href={PHONE_SIM_URL} target="_blank" rel="noopener">
          {PHONE_VIEW_COPY.link}
        </a>
      </div>
      {/* `active` stays on, so nothing jumps while the phone leaves; the overscroll lock goes with the view */}
      <PhoneSim className="pv-phone" active preset="iphone" fit="contain" sink={null} overscroll={on ? "x" : "none"}>
        <iframe className="pv-frame" name={PREVIEW_FRAME_NAME} src={PREVIEW_FRAME_SRC} title={PHONE_VIEW_COPY.frameTitle} onLoad={onLoad} />
      </PhoneSim>
    </div>
  );
}
