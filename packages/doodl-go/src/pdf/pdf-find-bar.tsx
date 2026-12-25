"use client";

/** The find bar over the PDF. It shows a search and reports the keys; the search itself is `usePdfFind`'s. */

import React, { useEffect, useRef } from "react";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from "./pdf-icons";

export interface PdfFindBarProps {
  open: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  /** Index of the current match, from 0; -1 for none */
  activeIndex: number;
  totalMatches: number;
  caseSensitive: boolean;
  onCaseSensitiveChange: (caseSensitive: boolean) => void;
  /** Enter, or the button. Enter is reported without a match too: a search may still be waiting to run. */
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function PdfFindBar({
  open,
  query,
  onQueryChange,
  activeIndex,
  totalMatches,
  caseSensitive,
  onCaseSensitiveChange,
  onNext,
  onPrev,
  onClose,
}: PdfFindBarProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const step = (label: string, go: () => void, icon: React.ReactNode) => (
    <button
      type="button"
      className="dg-btn dg-btn-icon"
      aria-label={label}
      title={label}
      aria-disabled={totalMatches === 0}
      onClick={() => {
        if (totalMatches > 0) go();
      }}
    >
      {icon}
    </button>
  );

  return (
    <div
      className="dg-float dg-find"
      data-dg-open={open ? "true" : "false"}
      role="search"
      aria-label="Find in document"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // (nothing behind the bar is to close with it)
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <input
        ref={inputRef}
        type="search"
        className="dg-field dg-find-input"
        aria-label="Find"
        placeholder="Find"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          // (Enter that ends an input method's composition is not ours)
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (e.shiftKey) onPrev();
          else onNext();
        }}
      />
      <span className="dg-find-count" aria-live="polite">
        {!query ? "" : totalMatches ? `${activeIndex + 1}/${totalMatches}` : "No match"}
      </span>
      <button
        type="button"
        className="dg-btn dg-btn-icon"
        aria-label="Match case"
        title="Match case"
        aria-pressed={caseSensitive}
        onClick={() => onCaseSensitiveChange(!caseSensitive)}
      >
        Aa
      </button>
      {step("Previous match", onPrev, <ArrowUpIcon />)}
      {step("Next match", onNext, <ArrowDownIcon />)}
      <button type="button" className="dg-btn dg-btn-icon" aria-label="Close find" title="Close find" onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  );
}
