"use client";

/**
 * The phone view's state and its address. `/phone` is the home page with the view on: switching changes the address in
 * place (Next keeps the same tree, so nothing is mounted again), and Back and Forward follow (phone-address.ts). The
 * words are in phone-view-copy.ts, the pure rules in phone-view.ts.
 */

import { fingerPressed } from "phone-pocket";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { createPhoneAddress, type AddressWindow, type PhoneAddress } from "./phone-address";
import { ABOVE_STUDIO, PHONE_VIEW_QUERY, isPlainClick, leavesOnResize, phoneViewFor } from "./phone-view";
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

/** `button` is the small phone's ref: the focus goes back to it. */
export function usePhoneView(button: RefObject<HTMLAnchorElement | null>): PhoneView {
  const [view, setView] = useState({ on: false, opened: false });
  const [framed, setFramed] = useState<boolean | null>(null);
  const onRef = useRef(false);
  /** Set once the page runs, and only outside a frame. */
  const address = useRef<PhoneAddress | null>(null);

  const show = useCallback((on: boolean) => {
    onRef.current = on;
    setView((v) => ({ on, opened: v.opened || on }));
  }, []);

  const leave = useCallback(
    (refocus?: boolean) => {
      if (!onRef.current) return;
      address.current?.leave();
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
      address.current?.open();
      show(true);
    },
    [leave, show],
  );

  useEffect(() => {
    const inFrame = window.self !== window.top;
    setFramed(inFrame); // eslint-disable-line react-hooks/set-state-in-effect
    if (inFrame) return;
    const wide = window.matchMedia(PHONE_VIEW_QUERY);
    const steps = createPhoneAddress(window as unknown as AddressWindow);
    address.current = steps;
    show(phoneViewFor(window.location.pathname, wide.matches));
    const onStep = () => show(steps.popped() && wide.matches);
    const onWidth = () => {
      if (leavesOnResize(onRef.current, wide.matches)) leave();
    };
    window.addEventListener("popstate", onStep);
    wide.addEventListener("change", onWidth);
    return () => {
      window.removeEventListener("popstate", onStep);
      wide.removeEventListener("change", onWidth);
      steps.destroy();
      address.current = null;
    };
  }, [show, leave]);

  // Escape leaves, unless something open above the studio takes it. It goes no further: the hidden document's drawing
  // surfaces listen on the window too. (The frame's own Escape: phone-pocket's stage.)
  useEffect(() => {
    if (!view.on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // a finger that is down in the phone gives up its press with this key, which it hears by itself on this window
      if (fingerPressed(window)) return e.stopPropagation();
      if (e.defaultPrevented || e.isComposing || document.querySelector(ABOVE_STUDIO)) return;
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
    openDrawing: (id) => {
      leave();
      return api.openDrawing(id);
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
