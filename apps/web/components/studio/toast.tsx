"use client";

import { useRef } from "react";
import type { StudioApi } from "./types";

/** The status toast. Keeps the last message while it fades out. */
export function Toast({ api }: { api: StudioApi }) {
  const last = useRef("");
  if (api.toastMessage !== null) last.current = api.toastMessage;
  return (
    <div className={api.toastMessage !== null ? "toast on" : "toast"} role="status" aria-live="polite">
      {last.current}
    </div>
  );
}
