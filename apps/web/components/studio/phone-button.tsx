"use client";

import type { RefObject } from "react";
import { Icon } from "./icons";
import { PHONE_VIEW_PATH } from "./phone-view";
import { PHONE_VIEW_COPY } from "./phone-view-copy";
import type { PhoneView } from "./use-phone-view";

/**
 * The first pill of the top right column: a real link to `/phone` that a plain click turns into a switch in place.
 * phone-view.css keeps its place from the first paint and shows it in wide windows only; a framed page has none.
 */
export function PhoneButton({ view, linkRef }: { view: PhoneView; linkRef: RefObject<HTMLAnchorElement | null> }) {
  if (view.framed !== false) return null;
  return (
    <a
      ref={linkRef}
      className="pv-btn"
      href={PHONE_VIEW_PATH}
      aria-label={PHONE_VIEW_COPY.button}
      title={PHONE_VIEW_COPY.button}
      aria-current={view.on ? "page" : undefined}
      onClick={view.onButtonClick}
    >
      <Icon name="phone" />
    </a>
  );
}
