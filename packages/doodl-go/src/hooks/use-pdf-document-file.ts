"use client";

import type { PdfSource } from "@n-uf/doodl-react-pdf";
import { useEffect, useState } from "react";

/**
 * The `file` value to hand to react-pdf's `<Document>` for a PDF source.
 *
 * A `File` is turned into an object URL. Handing react-pdf the `File` itself
 * makes it read the bytes once and keep them in state as `{ data }`; pdf.js
 * then transfers that buffer to its worker (detaching it) on every
 * `getDocument` call. React replays effects on a fiber that is already loaded
 * (StrictMode in development, a Suspense boundary revealing its content again
 * while a lazy page loads), so a second `getDocument` with the same, now
 * detached, buffer throws "Cannot perform Construct on a detached
 * ArrayBuffer" and takes the whole tree down. A URL source is only fetched,
 * so a replay is harmless.
 *
 * Returns `null` for no source and while the object URL for a `File` is not
 * ready yet. A URL string passes through unchanged.
 */
export function usePdfDocumentFile(source: PdfSource): string | null {
  const [resolved, setResolved] = useState<{ file: File; url: string } | null>(
    null,
  );
  const file = typeof source === "string" || source === null ? null : source;

  useEffect(() => {
    if (!file) {
      return;
    }
    const url = URL.createObjectURL(file);
    setResolved({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (typeof source === "string" || source === null) {
    return source;
  }
  // The URL of an earlier file (or of the pass the effect has revoked) is not
  // handed on: wait for the one made for this file.
  return resolved?.file === source ? resolved.url : null;
}
