"use client";

import { resolveBehavior, type Bounds, type Point } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode, type Ref } from "react";
import { guardAriaDisabled } from "../headless/shortcuts";
import type { MarkEntry } from "../headless/types";
import { CheckIcon, CopyIcon, LocateIcon, TrashIcon } from "./icons";

export interface MarginCardProps {
  readonly entry: MarkEntry;
  /** In the type tree it is a `treeitem`, in reading order an `option`. */
  readonly isTree?: boolean;
  readonly isSelected?: boolean;
  /** The one mark the reader is at, of those that are selected. */
  readonly isCurrent?: boolean;
  /** `0` for the one tab stop of the list. */
  readonly tabIndex?: 0 | -1;
  /** What is searched for: it is marked in the text. */
  readonly query?: string;
  readonly readOnly?: boolean;
  /** The text was copied a moment ago. */
  readonly isCopied?: boolean;
  /** Whether a long text is shown whole. Left out: the card keeps it itself. */
  readonly isExpanded?: boolean;
  readonly onExpandedChange?: (isExpanded: boolean) => void;
  readonly onActivate?: (entry: MarkEntry) => void;
  readonly onCopy?: (entry: MarkEntry) => void;
  readonly onLocate?: (entry: MarkEntry) => void;
  readonly onDelete?: (entry: MarkEntry) => void;
  /** Under the text. */
  readonly renderNote?: (entry: MarkEntry) => ReactNode;
  /** Beside the card's own buttons. */
  readonly renderActions?: (entry: MarkEntry) => ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLElement>;
}

/** A text longer than this is cut: after three lines with a button for the rest, in the type tree after one. */
const CLIP_LENGTH = 140;
const TREE_CLIP_LENGTH = 12;

export const isLongMark = ({ text }: MarkEntry, isTree?: boolean): boolean => text.length > (isTree ? TREE_CLIP_LENGTH : CLIP_LENGTH);

export const canDeleteMark = ({ shape }: MarkEntry, readOnly?: boolean): boolean =>
  !readOnly && !shape.locked && resolveBehavior(shape.behavior).deletable;

export const getPageLabel = (pageNumber: number | null, prefix = "P"): string => (pageNumber === null ? "Sheet" : prefix + pageNumber);

const isPainted = (color?: string): color is string => !!color && color !== "none";

/** The mark's own colour, for the card's edge and the text markup in it. */
export function getMarkTint({ type, style: { fill, stroke } }: AnnotationShape): CSSProperties {
  const [first, second] = type === "text" ? [fill, stroke] : [stroke, fill];
  return { "--dg-tint": isPainted(first) ? first : isPainted(second) ? second : "currentColor" } as CSSProperties;
}

const PLAIN = "dg-quote";

/** On the page's paper if it is the page's text, else as it is. */
export const getQuoteClass = ({ shape, textSource }: MarkEntry): string =>
  shape.type === "text-markup" || textSource === "text-layer" || (textSource === "pending" && shape.type !== "text") ? `${PLAIN} dg-quote-chip` : PLAIN;

/** A mark's text as it looks on the page, with what is searched for in it. */
export function MarkQuote({ entry, query }: Pick<MarginCardProps, "entry" | "query">): ReactNode {
  const { text, type, label, shape } = entry;
  // (the stylesheet's own colours of a hit are for paper: off it, in the dark, they would not show)
  const hitStyle = getQuoteClass(entry) === PLAIN ? { background: "var(--dg-ink)", color: "var(--dg-panel)" } : undefined;
  const parts = query ? text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi")) : [text || label];
  const content = parts.map((part, i) =>
    i % 2 ? (
      <mark key={i} className="dg-hit" style={hitStyle}>
        {part}
      </mark>
    ) : (
      part
    )
  );
  return shape.type === "text-markup" ? (
    <span className="dg-mark" data-dg-mark={type}>
      {content}
    </span>
  ) : (
    content
  );
}

/** A drawn mark in small, sharp at every size. */
function Thumb({ shape, bounds: { x, y, width, height } }: { readonly shape: AnnotationShape; readonly bounds: Bounds }): ReactElement {
  const { fill, fillOpacity, stroke, strokeOpacity, strokeWidth = 2 } = shape.style;
  const scale = Math.min(42 / Math.max(width, 1), 26 / Math.max(height, 1));
  const cx = 27;
  const cy = 19;
  const place = (point: Point): Point => ({ x: cx + (point.x - x - width / 2) * scale, y: cy + (point.y - y - height / 2) * scale });
  const write = (point: Point): string => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
  const paint = {
    className: "dg-thumb-mark",
    fill: isPainted(fill) ? fill : "none",
    fillOpacity,
    stroke: isPainted(stroke) && strokeWidth > 0 ? stroke : "none",
    strokeOpacity,
    strokeWidth: Math.min(Math.max(strokeWidth * scale, 1.3), 4),
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  const turn = "rotation" in shape && shape.rotation ? `rotate(${(shape.rotation * 180) / Math.PI} ${cx} ${cy})` : undefined;
  let drawing: ReactElement;
  if (shape.type === "ellipse") drawing = <ellipse {...paint} cx={cx} cy={cy} rx={shape.rx * scale} ry={shape.ry * scale} transform={turn} />;
  else if (shape.type === "line") {
    const [start, end, control] = [place(shape.start), place(shape.end), shape.control && place(shape.control)];
    const head = (kind: string | undefined, tip: Point, from: Point): string => {
      if (kind !== "arrow") return "";
      const angle = Math.atan2(from.y - tip.y, from.x - tip.x);
      const side = (by: number): string => write({ x: tip.x + 7 * Math.cos(angle + by), y: tip.y + 7 * Math.sin(angle + by) });
      return `M${side(0.5)}L${write(tip)}L${side(-0.5)}`;
    };
    const d = `M${write(start)}${control ? `Q${write(control)} ` : "L"}${write(end)}`;
    drawing = <path {...paint} fill="none" d={d + head(shape.startHead, start, control ?? end) + head(shape.endHead, end, control ?? start)} />;
  } else if ("points" in shape) {
    // (a stroke has a point for each move of the pen: some are enough here)
    const step = shape.type === "polygon" ? 1 : Math.ceil(shape.points.length / 60);
    const path = shape.points.filter((_, i, { length }) => i % step === 0 || i === length - 1).map((point) => write(place(point)));
    const isClosed = shape.type === "polygon" || shape.closed;
    drawing = <path {...paint} fill={isClosed ? paint.fill : "none"} d={`M${path.join("L")}${isClosed ? "Z" : ""}`} />;
  } else {
    const [w, h] = shape.type === "rect" ? [shape.width * scale, shape.height * scale] : [width * scale, height * scale];
    drawing = <rect {...paint} x={cx - w / 2} y={cy - h / 2} width={w} height={h} transform={turn} />;
  }
  return (
    <svg className="dg-thumb" viewBox="0 0 54 38" aria-hidden="true" focusable="false">
      {drawing}
    </svg>
  );
}

const stop = (event: MouseEvent): void => event.stopPropagation();

/** One mark of the document in the margins. */
export function MarginCard({
  entry,
  isTree,
  isSelected = false,
  isCurrent,
  tabIndex = -1,
  query,
  readOnly,
  isCopied,
  isExpanded,
  onExpandedChange,
  onActivate,
  onCopy,
  onLocate,
  onDelete,
  renderNote,
  renderActions,
  className,
  ref,
}: MarginCardProps): ReactElement {
  const [isOpen, setOpen] = useState(false);
  const { id, shape, text, label, pageNumber } = entry;
  const isLong = isLongMark(entry, isTree);
  const isWhole = isExpanded ?? isOpen;
  const isDrawn = shape.type !== "text-markup" && shape.type !== "text";
  const note = renderNote?.(entry);
  const button = (name: string, icon: ReactElement, run: MarginCardProps["onCopy"], isOff?: boolean): ReactElement => (
    <button type="button" className="dg-btn dg-btn-icon" title={name} aria-label={name} aria-disabled={isOff || undefined} tabIndex={-1} onClick={guardAriaDisabled(() => run?.(entry))}>
      {icon}
    </button>
  );
  return (
    <article
      ref={ref}
      className={className ? `dg-card ${className}` : "dg-card"}
      style={getMarkTint(shape)}
      data-dg-mark-id={id}
      role={isTree ? "treeitem" : "option"}
      aria-level={isTree ? 2 : undefined}
      aria-expanded={isTree && isLong ? isWhole : undefined}
      aria-selected={isSelected}
      aria-current={isCurrent || undefined}
      aria-label={`${label}, ${getPageLabel(pageNumber, "page ")}${text && `: ${text}`}`}
      tabIndex={tabIndex}
      onClick={() => onActivate?.(entry)}
    >
      <div className="dg-card-meta">
        <span className="dg-chip">{getPageLabel(pageNumber)}</span>
        <span className="dg-card-kind">{label}</span>
      </div>
      <div className="dg-card-actions" onClick={stop}>
        {renderActions?.(entry)}
        {button(isCopied ? "Copied" : "Copy", isCopied ? <CheckIcon /> : <CopyIcon />, onCopy, !text)}
        {button("Locate", <LocateIcon />, onLocate)}
        {button("Delete", <TrashIcon />, onDelete, !canDeleteMark(entry, readOnly))}
      </div>
      <div className="dg-card-body">
        {isDrawn && <Thumb shape={shape} bounds={entry.bounds} />}
        {(text || !isDrawn) && (
          <p className={getQuoteClass(entry)} data-dg-clip={isLong && !isWhole ? "true" : undefined}>
            <MarkQuote entry={entry} query={query} />
          </p>
        )}
      </div>
      {isLong && (
        <button
          type="button"
          className="dg-card-more"
          tabIndex={-1}
          aria-expanded={isWhole}
          onClick={(event) => {
            stop(event);
            setOpen(!isWhole);
            onExpandedChange?.(!isWhole);
          }}
        >
          {isWhole ? "Show less" : "Show more"}
        </button>
      )}
      {note != null && note !== false && (
        <div className="dg-card-note" style={{ gridColumn: "1 / -1" }} onClick={stop}>
          {note}
        </div>
      )}
    </article>
  );
}
