"use client";

/**
 * The phone view's state and its address. `/phone` is the home page with the view on: switching is `history.pushState`
 * in place (Next keeps the same tree, so nothing is mounted again) and Back and Forward follow. The words are in
 * phone-view-copy.ts, the pure rules in phone-view.ts.
 */

import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { ABOVE_STUDIO, PHONE_VIEW_PATH, PHONE_VIEW_QUERY, isPhoneViewPath, isPlainClick, leavesOnResize, phoneViewFor } from "./phone-view";
import type { StudioApi } from "./types";

export interface PhoneView {
  on: boolean;
  /** The view has been on: from then on its frame stays mounted, so marks drawn in the phone are still there. */
  opened: boolean;
  /** This page is inside a frame; `null` until that is known (the server cannot). */
  framed: boolean | null;
  onButtonClick: (e: MouseEvent) => void;
  /** Back to the desktop studio; `refocus` puts the focus on the button. */
  leave: (refocus?: boolean) => void;
}

/** `button` is the phone button's ref: the focus goes back to it. */
export function usePhoneView(button: RefObject<HTMLAnchorElement | null>): PhoneView {
  const [view, setView] = useState({ on: false, opened: false });
  const [framed, setFramed] = useState<boolean | null>(null);
  const onRef = useRef(false);
  /** The address the view was opened from, with its query and fragment. */
  const home = useRef("/");

  const show = useCallback((on: boolean) => {
    onRef.current = on;
    setView((v) => ({ on, opened: v.opened || on }));
  }, []);

  const leave = useCallback(
    (refocus?: boolean) => {
      if (!onRef.current) return;
      if (isPhoneViewPath(window.location.pathname)) window.history.pushState(null, "", home.current);
      show(false);
      if (refocus) {
        window.focus(); // the focus may be in the frame
        button.current?.focus({ preventScroll: true });
      }
    },
    [show, button],
  );

  const onButtonClick = useCallback(
    (e: MouseEvent) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      if (onRef.current) return leave(true);
      const { pathname, search, hash } = window.location;
      if (!isPhoneViewPath(pathname)) {
        home.current = pathname + search + hash;
        window.history.pushState(null, "", PHONE_VIEW_PATH);
      }
      show(true);
    },
    [leave, show],
  );

  useEffect(() => {
    const inFrame = window.self !== window.top;
    setFramed(inFrame); // eslint-disable-line react-hooks/set-state-in-effect
    if (inFrame) return;
    const wide = window.matchMedia(PHONE_VIEW_QUERY);
    const sync = () => show(phoneViewFor(window.location.pathname, wide.matches));
    sync();
    const onWidth = () => {
      if (!leavesOnResize(onRef.current, wide.matches)) return;
      // no new history entry: the visitor did not navigate
      window.history.replaceState(null, "", home.current);
      show(false);
    };
    window.addEventListener("popstate", sync);
    wide.addEventListener("change", onWidth);
    return () => {
      window.removeEventListener("popstate", sync);
      wide.removeEventListener("change", onWidth);
    };
  }, [show]);

  // Escape leaves, unless something open above the studio takes it. It goes no further: the hidden document's drawing
  // surfaces listen on the window too. (The frame's own Escape: phone-stage.tsx.)
  useEffect(() => {
    if (!view.on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || document.querySelector(ABOVE_STUDIO)) return;
      e.preventDefault();
      e.stopPropagation();
      leave(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [view.on, leave]);

  // left by Back, a resize or a choice: a focus that was in the phone goes to the button
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !view.on) {
      const a = document.activeElement;
      if (!a || a === document.body || a.closest(".pv-stage")) button.current?.focus({ preventScroll: true });
    }
    was.current = view.on;
  }, [view.on, button]);

  return { on: view.on, opened: view.opened, framed, onButtonClick, leave };
}

/**
 * Choosing a document leaves the phone view. The sidebar's choices go through this api; a file opened from the picker or
 * a closed PDF changes the document by itself, which the effect sees.
 */
export function useLeaveOnChoice(view: PhoneView, api: StudioApi): StudioApi {
  const { on, leave } = view;
  const shown = `${api.doc}:${api.activePdfId}`;
  const last = useRef(shown);
  useEffect(() => {
    if (last.current === shown) return;
    last.current = shown;
    leave();
  }, [shown, leave]);
  if (!on) return api;
  return {
    ...api,
    openDoc: (d) => {
      leave();
      api.openDoc(d);
    },
    openPdf: (id) => {
      leave();
      api.openPdf(id);
    },
    pdf: {
      ...api.pdf,
      goToPage: (n) => {
        leave();
        api.pdf.goToPage(n);
      },
    },
  };
}
