"use client";

/**
 * useAnnotationDocumentRoot - the ref callback for the element that contains all
 * the pages of a document.
 *
 * It binds the document's input to that element with `bindDocumentInput`: one key
 * listener per document (keys act while focus is inside the element and not in an
 * editable field), a press on a page moves focus into the element, and a press in
 * the gap between pages clears the selection. Presses outside the element (side
 * panel, toolbar) keep the selection so those controls can act on it.
 */

import {
  bindDocumentInput,
  type AnnotationDocument,
  type DocumentInputOptions,
} from "@n-uf/doodl";
import { useCallback, useRef } from "react";
import { useAnnotationDocumentContext } from "./annotation-document-provider";

/**
 * Ref callback binding `doc` (default: the nearest provider's document) to the
 * element it is attached to. The returned function is stable while `doc` and the
 * options stay the same.
 */
export function useAnnotationDocumentRoot(
  doc?: AnnotationDocument | null,
  options: DocumentInputOptions = {}
): (element: HTMLElement | null) => void {
  const provided = useAnnotationDocumentContext();
  const target = doc ?? provided;
  const { keyTarget, extendedKeys, outside, gapArea } = options;
  const unbind = useRef<(() => void) | null>(null);

  // React calls the ref with null on unmount and when this function changes (a new
  // document or option), so binding and unbinding follow the element.
  const bind = useCallback(
    (element: HTMLElement | null): void => {
      unbind.current?.();
      unbind.current = null;
      if (element && target) {
        unbind.current = bindDocumentInput(target, element, {
          keyTarget,
          extendedKeys,
          outside,
          gapArea,
        });
      }
    },
    [target, keyTarget, extendedKeys, outside, gapArea]
  );

  return bind;
}
