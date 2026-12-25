"use client";

import { type ReactElement, useEffect, useRef, useState } from "react";
import { CloseIcon } from "./icons";

export type ToastTone = "info" | "success" | "error";

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

export interface ToastItem {
  readonly id?: string | number;
  readonly message: string;
  readonly tone?: ToastTone;
  readonly action?: ToastAction;
  readonly dismissible?: boolean;
  readonly durationMs?: number;
}

export interface ToastRegionProps {
  readonly toast: ToastItem | null;
  readonly onDismiss: () => void;
  readonly durationMs?: number;
  readonly className?: string;
}

export function ToastRegion({ toast, onDismiss, durationMs = 4000, className }: ToastRegionProps): ReactElement {
  const onDismissRef = useRef(onDismiss);
  const [hoveredKey, setHoveredKey] = useState<string | number | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | number | null>(null);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const toastKey = toast ? (toast.id ?? toast.message) : null;
  const isPaused = toastKey !== null && (hoveredKey === toastKey || focusedKey === toastKey);
  const isError = toast?.tone === "error";
  const effectiveDuration = toast?.durationMs ?? durationMs;

  useEffect(() => {
    if (!toast || isError || isPaused) return;
    if (!Number.isFinite(effectiveDuration) || effectiveDuration <= 0) return;

    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, effectiveDuration);

    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, isError, isPaused, effectiveDuration]);

  const classes = ["dg-float", "dg-toast", className ?? ""].filter(Boolean).join(" ");

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      data-dg-open={toast != null ? "true" : "false"}
      data-dg-tone={toast?.tone ?? "info"}
      className={classes}
      onMouseEnter={() => {
        if (toastKey !== null) setHoveredKey(toastKey);
      }}
      onMouseLeave={() => {
        setHoveredKey(null);
      }}
      onPointerEnter={() => {
        if (toastKey !== null) setHoveredKey(toastKey);
      }}
      onPointerLeave={() => {
        setHoveredKey(null);
      }}
      onFocus={() => {
        if (toastKey !== null) setFocusedKey(toastKey);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusedKey(null);
        }
      }}
    >
      {toast ? (
        <>
          <span className="dg-toast-message">{toast.message}</span>
          {toast.action ? (
            <button type="button" className="dg-btn" onClick={toast.action.onClick}>
              {toast.action.label}
            </button>
          ) : null}
          {toast.dismissible !== false ? (
            <button
              type="button"
              className="dg-btn dg-btn-icon"
              aria-label="Dismiss notification"
              onClick={onDismiss}
            >
              <CloseIcon />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
