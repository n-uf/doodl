"use client";

/**
 * The small phone over the tool dock (phone-pocket): a real link to `/phone` that a plain click turns into a switch in
 * place. While the phone is out its place shows a dashed outline and brings it back. phone-view.css places it, in wide
 * windows only; use-floating-layout.ts keeps the floating bars clear of it.
 */

import { useEffect, type RefObject } from "react";
import { smallPhoneHtml, startHint, startNodding } from "phone-pocket";
import { studioStorage } from "@/lib/preview-frame";
import { ABOVE_FRAMED, PHONE_VIEW_PATH, PHONE_VIEW_QUERY } from "./phone-view";
import { PHONE_VIEW_COPY, SMALL_PHONE_WORDS } from "./phone-view-copy";
import type { PhoneView } from "./use-phone-view";

const HTML = { __html: smallPhoneHtml(SMALL_PHONE_WORDS) };

/** Set once the bubble has shown by itself, or the phone has been used: it comes on a first visit only. */
const HINT_KEY = "doodl-phone-hint";
const hintSeen = (): boolean => {
  try {
    return studioStorage().getItem(HINT_KEY) !== null;
  } catch {
    return true; // nowhere to remember it: rather no hint than one on every visit
  }
};
const rememberHint = () => {
  try {
    studioStorage().setItem(HINT_KEY, "1");
  } catch {
    /* private mode */
  }
};

export function SmallPhone({ view, linkRef }: { view: PhoneView; linkRef: RefObject<HTMLAnchorElement | null> }) {
  const { framed, opened } = view;
  useEffect(() => {
    const small = linkRef.current;
    if (!small || framed !== false) return;
    if (opened) return rememberHint();
    const stopNodding = startNodding(small);
    const stopHint =
      window.matchMedia(PHONE_VIEW_QUERY).matches && !hintSeen()
        ? startHint(small, { blocked: () => !!document.querySelector(ABOVE_FRAMED) || small.hasAttribute("data-covered"), shown: rememberHint })
        : undefined;
    return () => {
      stopNodding();
      stopHint?.();
    };
  }, [framed, opened, linkRef]);

  if (framed) return null;
  return (
    <a
      ref={linkRef}
      className="pp-small"
      id="smallphone"
      href={PHONE_VIEW_PATH}
      draggable={false}
      aria-label={view.on ? PHONE_VIEW_COPY.back : PHONE_VIEW_COPY.open}
      aria-current={view.on ? "page" : undefined}
      onClick={view.onButtonClick}
      dangerouslySetInnerHTML={HTML}
    />
  );
}
