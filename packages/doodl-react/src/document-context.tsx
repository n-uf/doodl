"use client";

/**
 * A document for the components below, and hooks that render what it says.
 *
 * What moves with the pointer (a stroke that is being drawn, a shape that is being dragged) is in none of
 * these: the views paint it themselves, and no component renders for it. Read it with
 * `doc.subscribeEphemeral` if you need it.
 */

import type { BaseShape, DocumentSnapshot, DoodlDocument, PageId, PageSnapshot } from "@n-uf/doodl";
import React, { createContext, useCallback, useContext, useRef, useSyncExternalStore } from "react";
import type { AnnotationShape } from "./annotation-document";

const DocumentContext = createContext<DoodlDocument | null>(null);

export interface DoodlDocumentProviderProps<TShape extends BaseShape = AnnotationShape> {
  /** One of `createAnnotationDocument`, or of `createDocument` of `@n-uf/doodl`. Keep it: a new one is another drawing. */
  doc: DoodlDocument<TShape>;
  children?: React.ReactNode;
}

/** Gives the layers and hooks below it one document. */
export function DoodlDocumentProvider<TShape extends BaseShape = AnnotationShape>({ doc, children }: DoodlDocumentProviderProps<TShape>): React.ReactElement {
  return <DocumentContext value={doc as unknown as DoodlDocument}>{children}</DocumentContext>;
}

/**
 * The document of the nearest `<DoodlDocumentProvider>`, or `null` without one: for a component that shows the
 * provider's document and makes its own where there is none.
 */
export function useProvidedDocument<TShape extends BaseShape = AnnotationShape>(): DoodlDocument<TShape> | null {
  return useContext(DocumentContext) as unknown as DoodlDocument<TShape> | null;
}

/**
 * The document that was given, or one that is made on the first need and kept. (Internal.) It is never ended:
 * it holds no element and no timer, so it goes with the component.
 */
export function useOwnDocument<TShape extends BaseShape>(given: DoodlDocument<TShape> | null | undefined, create: () => DoodlDocument<TShape>): DoodlDocument<TShape> {
  const own = useRef<DoodlDocument<TShape> | null>(null);
  if (!given && own.current === null) own.current = create();
  return given ?? own.current!;
}

/** The document of the nearest `<DoodlDocumentProvider>`. Throws without one. */
export function useDoodlDocument<TShape extends BaseShape = AnnotationShape>(): DoodlDocument<TShape> {
  const doc = useProvidedDocument<TShape>();
  if (!doc) throw new Error("useDoodlDocument needs a <DoodlDocumentProvider> above it");
  return doc;
}

/**
 * What a document says: its pages, selection, tool, styles and undo. Renders again when any of it changes,
 * and never for a pointer that moves.
 */
export function useDocument<TShape extends BaseShape>(doc: DoodlDocument<TShape>): DocumentSnapshot<TShape> {
  return useSyncExternalStore(doc.subscribe, doc.getSnapshot, doc.getSnapshot);
}

/** The shapes of one page in paint order. Renders again only when a shape of this page changes. */
export function usePageShapes<TShape extends BaseShape>(doc: DoodlDocument<TShape>, pageId: PageId): PageSnapshot<TShape> {
  const getShapes = useCallback(() => doc.getPageSnapshot(pageId), [doc, pageId]);
  return useSyncExternalStore(doc.subscribe, getShapes, getShapes);
}
