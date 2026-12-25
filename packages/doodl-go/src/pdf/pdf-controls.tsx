"use client";

/** Pages, view, zoom and fit of the PDF. State is the host's (`usePdfViewportScale`, `useCyclingFitMode`). */

import type { PdfFitMode, PdfViewMode } from "@n-uf/doodl-react-pdf";
import { getPdfFitCycleTitle, getPdfFitModeDescriptor, nextPdfFitMode } from "@n-uf/doodl-react-pdf/hooks";
import React, { useState } from "react";
import { MinusIcon, NextIcon, PlusIcon, PrevIcon, ScrollViewIcon, SingleViewIcon } from "./pdf-icons";

export interface PdfControlsProps {
  /** The page shown, from 1 */
  currentPage: number;
  numPages: number;
  onPageChange: (page: number) => void;
  viewMode: PdfViewMode;
  onViewModeChange: (viewMode: PdfViewMode) => void;
  scale: number;
  /** Default 0.5, as in `usePdfViewportScale` */
  minScale?: number;
  /** Default 3, as in `usePdfViewportScale` */
  maxScale?: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  fitMode: PdfFitMode;
  /** Whether the zoom is what `fitMode` gives now: the light on the button */
  fitActive: boolean;
  onFitCycle: () => void;
  /** Nothing to control: no PDF is open */
  disabled?: boolean;
}

export function PdfControls({
  currentPage,
  numPages,
  onPageChange,
  viewMode,
  onViewModeChange,
  scale,
  minScale = 0.5,
  maxScale = 3,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  fitMode,
  fitActive,
  onFitCycle,
  disabled = false,
}: PdfControlsProps): React.ReactElement {
  // What is typed, until it is committed; else the field shows the page.
  const [draft, setDraft] = useState<string | null>(null);
  const [draftOf, setDraftOf] = useState(currentPage);
  if (draftOf !== currentPage) {
    setDraftOf(currentPage);
    setDraft(null);
  }
  const commit = (): void => {
    if (draft === null) return;
    setDraft(null);
    const typed = parseInt(draft, 10);
    const page = Math.max(1, Math.min(typed, numPages));
    if (!disabled && page !== currentPage && !Number.isNaN(page)) onPageChange(page);
  };

  /** A button that is off stays focusable, and says so. */
  const button = (label: string, className: string, off: boolean, onClick: () => void, content: React.ReactNode, more?: object) => (
    <button
      type="button"
      className={className}
      title={label}
      aria-label={label}
      aria-disabled={off}
      onClick={() => {
        if (!off) onClick();
      }}
      {...more}
    >
      {content}
    </button>
  );
  const iconButton = "dg-btn dg-btn-icon";
  const view = (mode: PdfViewMode, label: string, icon: React.ReactNode) =>
    button(label, "dg-seg-item", disabled, () => onViewModeChange(mode), icon, { "aria-pressed": viewMode === mode });
  const percent = `${Math.round(scale * 100)}%`;
  const fit = getPdfFitModeDescriptor(fitMode);
  const fitTitle = getPdfFitCycleTitle(fit, getPdfFitModeDescriptor(nextPdfFitMode(fitMode)));

  return (
    <>
      <div className="dg-group" role="group" aria-label="Pages">
        {button("Previous page", iconButton, disabled || currentPage <= 1, () => onPageChange(currentPage - 1), <PrevIcon />)}
        <input
          type="text"
          inputMode="numeric"
          className="dg-field dg-page-input"
          aria-label="Page"
          aria-disabled={disabled}
          readOnly={disabled}
          value={draft ?? (numPages ? currentPage : "")}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
        <span className="dg-page-count">of {numPages}</span>
        {button("Next page", iconButton, disabled || currentPage >= numPages, () => onPageChange(currentPage + 1), <NextIcon />)}
      </div>
      <div className="dg-group dg-hide-lg">
        <div className="dg-seg" role="group" aria-label="View">
          {view("scroll", "Scroll pages", <ScrollViewIcon />)}
          {view("single", "Single page", <SingleViewIcon />)}
        </div>
      </div>
      <div className="dg-group" role="group" aria-label="Zoom">
        {button("Zoom out", iconButton, disabled || scale <= minScale, onZoomOut, <MinusIcon />)}
        {button(`${percent}, reset zoom`, "dg-btn dg-zoom-value", disabled, onZoomReset, percent)}
        {button("Zoom in", iconButton, disabled || scale >= maxScale, onZoomIn, <PlusIcon />)}
        {button(
          fitTitle,
          "dg-btn dg-fit dg-hide-lg",
          disabled,
          onFitCycle,
          <>
            <span className="dg-led" aria-hidden="true" />
            {fit.label}
          </>,
          { "data-dg-on": fitActive ? "true" : "false" },
        )}
      </div>
    </>
  );
}
