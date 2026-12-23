"use client";

import { useRef } from "react";
import type { StudioApi } from "./types";

/** The status toast. Keeps the last message while it fades out. Marks that could not be saved can be taken away as JSON. */
export function Toast({ api }: { api: StudioApi }) {
  const last = useRef({ message: "", keep: false });
  if (api.toastMessage !== null) last.current = { message: api.toastMessage, keep: api.toastKeep };
  const { message, keep } = last.current;
  return (
    <div className={"toast" + (api.toastMessage !== null ? " on" : "") + (keep ? " keep" : "")} role="status" aria-live="polite">
      {message}
      {keep && (
        <button type="button" onClick={api.exportJson}>
          Export JSON
        </button>
      )}
    </div>
  );
}
