"use client";

/**
 * The phone itself (phone-pocket's stage): the flight, the frame with the live site inside, the island, the settings and
 * the teaser. Loaded on the first opening of the phone view (studio.tsx imports it lazily) and kept from then on, so marks
 * drawn in the phone stay. The frame's page is the site with a marker query (lib/preview-frame.ts).
 */

import { useEffect, useRef, type RefObject } from "react";
import { createPhoneStage, type PhoneStage as Stage } from "phone-pocket/stage";
import { PREVIEW_FRAME_NAME, PREVIEW_FRAME_SRC } from "@/lib/preview-frame";
import { ABOVE_FRAMED, listenForStroke } from "./phone-view";
import { PHONE_SIM_URL, PHONE_VIEW_COPY, STAGE_WORDS } from "./phone-view-copy";

export interface PhoneStageProps {
  on: boolean;
  onEscape: () => void;
  /** The small phone it flies out of and back into. */
  small: RefObject<HTMLElement | null>;
}

export function PhoneStage({ on, onEscape, small }: PhoneStageProps) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  useEffect(() => {
    if (!host.current) return;
    const made = createPhoneStage({
      host: host.current,
      small: () => small.current,
      words: STAGE_WORDS,
      homeUrl: PHONE_SIM_URL,
      frame: { src: PREVIEW_FRAME_SRC, name: PREVIEW_FRAME_NAME, title: PHONE_VIEW_COPY.frameTitle, ready: "signal" },
      firstGesture: listenForStroke,
      busy: (win) => !!win.document.querySelector(ABOVE_FRAMED),
      onEscape: () => escape.current(),
    });
    stage.current = made;
    return () => {
      made.destroy();
      stage.current = null;
    };
  }, [small]);

  // after the stage above exists (effects run in order)
  useEffect(() => {
    if (on) stage.current?.open();
    else stage.current?.close();
  }, [on]);

  return <div className="pv-stage" ref={host} />;
}
