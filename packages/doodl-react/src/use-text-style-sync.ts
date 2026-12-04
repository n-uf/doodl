"use client";

/**
 * Keeps a `textStyle` prop in step with the instance that takes new text.
 *
 * Shared by `useDoodl` and `PageAnnotationLayer`: both have a `textStyle` prop
 * and something with a `setTextStyle` (the engine instance, the page
 * controller). The prop is applied at creation by the owner (as the engine's
 * `initialTextStyle`); after that only the fields that changed are sent, so a
 * value the host set through `setTextStyle` survives a change of another field.
 */

import type { TextStyle } from "@n-uf/doodl";
import { useEffect, useRef } from "react";

/** The `textStyle` fields but `color`, which is synced by key (see the effect) */
const TEXT_STYLE_FIELDS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "textAlign",
  "opacity",
] as const;

/** A `textStyle` prop as last synced: its values, and whether it had a `color` key */
export interface SyncedTextStyle {
  style: Partial<TextStyle>;
  hasColor: boolean;
}

export function syncedOf(prop: Partial<TextStyle> | undefined): SyncedTextStyle {
  return {
    style: { ...prop },
    hasColor: prop !== undefined && "color" in prop,
  };
}

/** What takes the text style: the engine instance, or a page controller */
export interface TextStyleTarget {
  setTextStyle(style: Partial<TextStyle>): void;
}

/**
 * Sync the `textStyle` prop to `targetRef.current`. Keyed by field, so a new
 * object with the same values (an inline literal) does nothing, and only the
 * fields that changed since the last sync are sent: a value the host set
 * through `setTextStyle` stays until the prop changes that field itself. A
 * field left out is left alone, `color` too: only the key with an undefined
 * value (`{ color: undefined }`) clears it, so new text follows the drawing
 * fill.
 *
 * Returns the ref holding what the prop was last synced to. The owner sets it
 * to `syncedOf(prop)` whenever it creates a target that starts from the prop.
 */
export function useTextStyleSync(
  textStyleProp: Partial<TextStyle> | undefined,
  targetRef: React.RefObject<TextStyleTarget | null>
): React.MutableRefObject<SyncedTextStyle> {
  // What the `textStyle` prop last asked for (the prop at mount at first), so
  // a change sends only the fields that changed
  const syncedTextStyleRef = useRef<SyncedTextStyle>(syncedOf(textStyleProp));

  const hasTsColor = textStyleProp !== undefined && "color" in textStyleProp;
  const {
    fontFamily: tsFontFamily,
    fontSize: tsFontSize,
    fontWeight: tsFontWeight,
    fontStyle: tsFontStyle,
    textAlign: tsTextAlign,
    color: tsColor,
    opacity: tsOpacity,
  } = textStyleProp ?? {};
  useEffect(() => {
    const next: Partial<TextStyle> = {
      fontFamily: tsFontFamily,
      fontSize: tsFontSize,
      fontWeight: tsFontWeight,
      fontStyle: tsFontStyle,
      textAlign: tsTextAlign,
      opacity: tsOpacity,
    };
    const prev = syncedTextStyleRef.current;
    const patch: Partial<TextStyle> = {};
    for (const key of TEXT_STYLE_FIELDS) {
      if (next[key] !== undefined && next[key] !== prev.style[key]) {
        Object.assign(patch, { [key]: next[key] });
      }
    }
    // A colour is sent when the key is new or its value changed, `undefined` included
    if (hasTsColor && (!prev.hasColor || tsColor !== prev.style.color)) {
      patch.color = tsColor;
    }
    syncedTextStyleRef.current = {
      style: { ...next, color: tsColor },
      hasColor: hasTsColor,
    };
    if (Object.keys(patch).length > 0) targetRef.current?.setTextStyle(patch);
  }, [
    targetRef,
    hasTsColor,
    tsFontFamily,
    tsFontSize,
    tsFontWeight,
    tsFontStyle,
    tsTextAlign,
    tsColor,
    tsOpacity,
  ]);

  return syncedTextStyleRef;
}
