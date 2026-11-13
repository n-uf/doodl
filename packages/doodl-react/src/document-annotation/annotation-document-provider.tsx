"use client";

/**
 * AnnotationDocumentProvider - gives every `PageAnnotationLayer` below it one
 * shared `AnnotationDocument`, so the pages of a host share one selection, one
 * undo history, one tool and one keyboard.
 *
 * Context only, no DOM: put `useAnnotationDocumentRoot(doc)` on the element that
 * contains all the pages (it binds focus, keys and gap clicks).
 *
 * @example
 * ```tsx
 * const doc = useAnnotationDocument({ tool, onShapesChange });
 * const rootRef = useAnnotationDocumentRoot(doc);
 * return (
 *   <AnnotationDocumentProvider document={doc}>
 *     <div ref={rootRef}>
 *       <PageAnnotationLayer pageId={1} pageWidth={612} pageHeight={792} scale={1} />
 *       <PageAnnotationLayer pageId={2} pageWidth={612} pageHeight={792} scale={1} />
 *     </div>
 *   </AnnotationDocumentProvider>
 * );
 * ```
 */

import type { AnnotationDocument } from "@n-uf/doodl";
import React, { createContext, useContext } from "react";
import {
  useAnnotationDocument,
  type UseAnnotationDocumentOptions,
} from "./use-annotation-document";

const AnnotationDocumentContext = createContext<AnnotationDocument | null>(null);

export interface AnnotationDocumentProviderProps extends UseAnnotationDocumentOptions {
  children?: React.ReactNode;
}

/**
 * Provide a document to the layers below. Pass `document` (from
 * `useAnnotationDocument`) to own it yourself, or pass the same options as
 * `useAnnotationDocument` and the provider creates one; read it back with
 * `useAnnotationDocumentContext()`.
 */
export function AnnotationDocumentProvider({
  children,
  ...options
}: AnnotationDocumentProviderProps): React.ReactElement {
  const doc = useAnnotationDocument(options);
  return (
    <AnnotationDocumentContext.Provider value={doc}>
      {children}
    </AnnotationDocumentContext.Provider>
  );
}

/**
 * The document of the nearest `AnnotationDocumentProvider`, or `null` outside one
 * (a layer outside a provider keeps a private one-page document).
 */
export function useAnnotationDocumentContext(): AnnotationDocument | null {
  return useContext(AnnotationDocumentContext);
}
