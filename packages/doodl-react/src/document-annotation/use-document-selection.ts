"use client";

/**
 * useDocumentSelection / useDocumentHistory - the document's selection and undo
 * state as React state, through `useSyncExternalStore` on the document's stable
 * snapshots (the same object until something in it changes).
 */

import type {
  AnnotationDocument,
  DocumentHistoryState,
  DocumentSelection,
} from "@n-uf/doodl";
import { useCallback, useSyncExternalStore } from "react";

const EMPTY_SELECTION: DocumentSelection = Object.freeze({
  ids: Object.freeze([]) as readonly string[],
  byPage: new Map() as ReadonlyMap<string, readonly string[]>,
});

const EMPTY_HISTORY: DocumentHistoryState = Object.freeze({
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  undoPageIds: Object.freeze([]) as readonly string[],
  redoPageIds: Object.freeze([]) as readonly string[],
});

/**
 * The document selection: ids in selection order and grouped by page. The same
 * object is returned until the selection changes. An absent document gives an
 * empty selection.
 */
export function useDocumentSelection(
  doc: AnnotationDocument | null | undefined
): DocumentSelection {
  const subscribe = useCallback(
    (onChange: () => void) => (doc ? doc.on("selectionChange", onChange) : () => {}),
    [doc]
  );
  const getSnapshot = useCallback(() => (doc ? doc.getSelection() : EMPTY_SELECTION), [doc]);
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_SELECTION);
}

/**
 * Undo/redo availability, labels and the pages the next undo/redo changes. The
 * same object is returned until something in it changes. An absent document gives
 * "nothing to undo".
 */
export function useDocumentHistory(
  doc: AnnotationDocument | null | undefined
): DocumentHistoryState {
  const subscribe = useCallback(
    (onChange: () => void) => (doc ? doc.on("historyChange", onChange) : () => {}),
    [doc]
  );
  const getSnapshot = useCallback(() => (doc ? doc.historyState() : EMPTY_HISTORY), [doc]);
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_HISTORY);
}
