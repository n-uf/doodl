"use client";

import { getToolDefinition, useDocument } from "@n-uf/doodl-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";
import { FOLIO_DRAWING_INKS, FOLIO_MARKUP_TINTS } from "../headless/palette";
import { guardAriaDisabled } from "../headless/shortcuts";
import { useToolProperties } from "../headless/tool-properties";
import { STUDIO_BREAKPOINTS, type StudioController, type ToolProperties } from "../headless/types";
import { ArrangeControls } from "./arrange-controls";
import { ArrangeFrontIcon, MarkerFxIcon, ToolIcon } from "./icons";
import { MarkerLook } from "./marker-look";
import { Popover } from "./popover";

export interface PropertyStripProps {
  readonly controller: StudioController;
  /** The studio's shell: popovers stay inside it. */
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly endSlot?: ReactNode;
  readonly className?: string;
}

type Paint = "fill" | "stroke";
/** What opens from the strip. */
type Panel = Paint | "markerLook" | "arrange";
type Color = { readonly name: string; readonly value: string };

const FONTS = [
  { name: "Hand", value: '"Bradley Hand","Segoe Print",cursive' },
  { name: "Serif", value: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif' },
  { name: "Sans", value: "system-ui,sans-serif" },
  { name: "Mono", value: "ui-monospace,Menlo,Consolas,monospace" },
] as const;
const MIN_FONT = 10;
const MAX_FONT = 48;

const isNone = (color: string | undefined): boolean => !color || color === "none";
const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** (one count for all strips, as two can show one document) */
let lastGesture = 0;

/**
 * Names the gesture that a change is a part of, so that a drag is one step of undo however long it rests, and the next drag
 * another however soon it comes. A gesture goes from the press to its end, also where that is beside the control. Without a
 * press (keys, the browser's colour picker) it goes from the first change until the field is left or pressed again.
 */
function createGestures() {
  let open: { readonly prop: string; readonly key: string; readonly pointerId?: number; readonly listeners: AbortController } | null = null;
  const end = (event?: { readonly pointerId: number }): void => {
    // (another finger that is lifted ends nothing)
    if (!open || (event && event.pointerId !== open.pointerId)) return;
    open.listeners.abort();
    open = null;
  };
  const begin = (prop: string, pointerId?: number) => {
    end();
    return (open = { prop, key: `${prop}:${++lastGesture}`, pointerId, listeners: new AbortController() });
  };
  return {
    end,
    /** For `set`: the gesture that is under way on this control, or a new one. */
    of: (prop: string) => ({ coalesceKey: (open?.prop === prop ? open : begin(prop)).key }),
    /** The handlers of the control. */
    on: (prop: string) => ({
      onPointerDown({ pointerId }: { readonly pointerId: number }): void {
        const { signal } = begin(prop, pointerId).listeners;
        for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, end, { capture: true, signal });
      },
      onPointerUp: end,
      onPointerCancel: end,
      onBlur: () => end(),
    }),
  };
}
type Gestures = ReturnType<typeof createGestures>;

interface SwatchesProps {
  readonly colors: readonly Color[];
  readonly value: string | undefined;
  readonly isMixed: boolean;
  readonly hasNone: boolean;
  /** Without this colour nothing would be left to see. */
  readonly isNoneDisabled: boolean;
  readonly noneLabel: string;
  readonly onPick: (color: string) => void;
}

function Swatches({ colors, value, isMixed, hasNone, isNoneDisabled, noneLabel, onPick }: SwatchesProps): ReactElement {
  const isOn = (color: string): boolean => !isMixed && (value ?? "none").toLowerCase() === color;
  return (
    <>
      {colors.map(({ name, value: color }) => (
        <button key={color} type="button" className="dg-swatch" aria-label={name} title={name} aria-pressed={isOn(color)} onClick={() => onPick(color)}>
          <span className="dg-dot" style={{ "--dg-swatch": color } as CSSProperties} />
        </button>
      ))}
      {hasNone && (
        <button
          type="button"
          className="dg-swatch"
          aria-label={noneLabel}
          title={noneLabel}
          aria-pressed={isOn("none")}
          aria-disabled={isNoneDisabled ? "true" : undefined}
          onClick={guardAriaDisabled(() => onPick("none"))}
        >
          <span className="dg-dot dg-dot-none" />
        </button>
      )}
    </>
  );
}

function Well({ ref, label, color, isOpen, onToggle }: { readonly ref: Ref<HTMLButtonElement>; readonly label: string; readonly color: string | undefined; readonly isOpen: boolean; readonly onToggle: () => void }): ReactElement {
  return (
    <button ref={ref} type="button" className="dg-well" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={isOpen} onClick={onToggle}>
      <span className={isNone(color) ? "dg-dot dg-dot-none" : "dg-dot"} style={isNone(color) ? undefined : ({ "--dg-swatch": color } as CSSProperties)} />
    </button>
  );
}

/** What is typed counts as soon as it is a size; the rest is put right when the field is left. */
function FontSize({ value, isMixed, on, onChange }: { readonly value: number; readonly isMixed: boolean; readonly on: ReturnType<Gestures["on"]>; readonly onChange: (size: number) => void }): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...on}
      type="number"
      className="dg-field"
      aria-label="Font size"
      min={MIN_FONT}
      max={MAX_FONT}
      value={draft ?? (isMixed ? "" : value)}
      onChange={({ target }) => {
        setDraft(target.value);
        const size = Number(target.value);
        if (size >= MIN_FONT && size <= MAX_FONT) onChange(size);
      }}
      onBlur={() => {
        const size = Number(draft);
        if (draft && Number.isFinite(size) && size !== clamp(size, MIN_FONT, MAX_FONT)) onChange(clamp(size, MIN_FONT, MAX_FONT));
        setDraft(null);
        on.onBlur();
      }}
    />
  );
}

function FontFamily({ value, isMixed, onChange }: { readonly value: string; readonly isMixed: boolean; readonly onChange: (family: string) => void }): ReactElement {
  const isOwn = !isMixed && !FONTS.some((font) => font.value === value);
  return (
    <select className="dg-field" aria-label="Font" value={isMixed ? "" : value} onChange={({ target }) => onChange(target.value)}>
      {isMixed && (
        <option value="" disabled>
          Mixed
        </option>
      )}
      {isOwn && <option value={value}>{value.split(",")[0]!.replaceAll('"', "")}</option>}
      {FONTS.map((font) => (
        <option key={font.name} value={font.value}>
          {font.name}
        </option>
      ))}
    </select>
  );
}

/** What can be set of the selected marks, else of what the tool draws next. */
export function PropertyStrip({ controller, shellRef, endSlot, className }: PropertyStripProps): ReactElement {
  const { doc, tool, showMarkerControls } = controller;
  const { target, properties, style, textStyle, mixed, set }: ToolProperties = useToolProperties(doc, controller);
  const count = useDocument(doc).selection.ids.length;
  const fillWell = useRef<HTMLButtonElement>(null);
  const strokeWell = useRef<HTMLButtonElement>(null);
  const markerButton = useRef<HTMLButtonElement>(null);
  const arrangeButton = useRef<HTMLButtonElement>(null);
  const [wanted, setOpened] = useState<Panel | null>(null);
  const [gestures] = useState(createGestures);
  useEffect(() => () => gestures.end(), [gestures]);

  const has = (property: Panel): boolean => properties.has(property) && (property !== "markerLook" || showMarkerControls);
  // (what it was opened from is gone: it closes, and stays so when that comes back)
  if (wanted && !has(wanted)) setOpened(null);
  const opened = wanted && has(wanted) ? wanted : null;
  const opens = (name: Panel) => (isOpen: boolean) => setOpened(isOpen ? name : null);

  // When the studio grows out of the compact tier (where Arrange has its six inline buttons), close the compact popover.
  useEffect(() => {
    const shell = shellRef.current;
    if (opened !== "arrange" || !shell) return;
    const { width: w, height: h } = STUDIO_BREAKPOINTS;
    const check = (width: number, height: number): void => {
      if (width >= w.md && height >= h.short) setOpened(null);
    };
    check(shell.clientWidth, shell.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentBoxSize[0];
      if (box) check(box.inlineSize, box.blockSize);
    });
    observer.observe(shell);
    return () => observer.disconnect();
  }, [opened, shellRef]);

  const { fill, fillOpacity = 1, stroke, strokeWidth = 2 } = style;
  const isClosed = has("fill") && has("stroke");
  const isMarker = has("fill") && !has("stroke") && !properties.has("fontFamily");
  // With both colours in a row there is room for the swatches on a wide studio only, and on a phone for none; the wells have them too.
  const swatchesClass = isClosed ? "dg-swatches dg-hide-lg" : "dg-swatches dg-hide-sm dg-hide-short";

  const paints = {
    fill: {
      colors: isMarker ? FOLIO_MARKUP_TINTS : FOLIO_DRAWING_INKS,
      value: fill,
      isMixed: mixed.has("fill"),
      hasNone: isClosed,
      isNoneDisabled: isNone(stroke) || strokeWidth <= 0,
      noneLabel: "No fill",
      onPick: (color) => void set({ fill: color }),
    },
    stroke: {
      colors: FOLIO_DRAWING_INKS,
      value: stroke,
      isMixed: mixed.has("stroke"),
      hasNone: isClosed,
      isNoneDisabled: isNone(fill),
      noneLabel: "No stroke",
      onPick: (color) => void set({ stroke: color }),
    },
  } satisfies Record<Paint, SwatchesProps>;

  const popoverOf = (paint: Paint, anchorRef: RefObject<HTMLButtonElement | null>): ReactElement => {
    const title = paint === "fill" ? "Fill" : "Stroke";
    const { value } = paints[paint];
    return (
      <Popover padded open={opened === paint} onOpenChange={opens(paint)} anchorRef={anchorRef} shellRef={shellRef} ariaLabel={`${title} color`}>
        <div className="dg-popover-head">
          <span className="dg-popover-title">{title}</span>
          <input
            type="color"
            className="dg-field dg-color"
            aria-label={`Custom ${paint} color`}
            value={/^#[\da-f]{6}$/i.test(value ?? "") ? value : FOLIO_DRAWING_INKS[0].value}
            {...gestures.on(paint)}
            onChange={(event) => set({ [paint]: event.target.value }, gestures.of(paint))}
          />
        </div>
        <div className="dg-swatch-grid">
          <Swatches {...paints[paint]} />
        </div>
      </Popover>
    );
  };

  return (
    <>
      <div className={className ? `dg-strip ${className}` : "dg-strip"} role="toolbar" aria-label="Properties">
        <div className="dg-context">
          {target === "tool" && <ToolIcon tool={tool} />}
          <span className="dg-context-name">{target === "tool" ? getToolDefinition(tool)?.label : count === 1 ? "1 mark" : `${count} marks`}</span>
        </div>
        {has("fill") && (
          <div className="dg-group" role="group" aria-label="Fill">
            <div className={swatchesClass}>
              <Swatches {...paints.fill} />
            </div>
            <Well ref={fillWell} label="Fill color" color={fill} isOpen={opened === "fill"} onToggle={() => opens("fill")(opened !== "fill")} />
          </div>
        )}
        {properties.has("fillOpacity") && (
          <div className="dg-group">
            <input
              type="range"
              className="dg-range"
              aria-label="Fill opacity"
              aria-valuetext={`${Math.round(fillOpacity * 100)}%`}
              title="Fill opacity"
              min={0.05}
              max={1}
              step={0.05}
              value={fillOpacity}
              {...gestures.on("fillOpacity")}
              onChange={(event) => set({ fillOpacity: Number(event.target.value) }, gestures.of("fillOpacity"))}
            />
            <span className="dg-value">{Math.round(fillOpacity * 100)}%</span>
          </div>
        )}
        {has("stroke") && (
          <div className="dg-group" role="group" aria-label="Stroke">
            <div className={swatchesClass}>
              <Swatches {...paints.stroke} />
            </div>
            <Well ref={strokeWell} label="Stroke color" color={stroke} isOpen={opened === "stroke"} onToggle={() => opens("stroke")(opened !== "stroke")} />
          </div>
        )}
        {properties.has("strokeWidth") && (
          <div className="dg-group">
            <input
              type="range"
              className="dg-range"
              aria-label="Stroke width"
              aria-valuetext={`${strokeWidth}px`}
              title="Stroke width"
              min={1}
              max={12}
              step={0.5}
              value={strokeWidth}
              {...gestures.on("strokeWidth")}
              onChange={(event) => set({ strokeWidth: Number(event.target.value) }, gestures.of("strokeWidth"))}
            />
            <span className="dg-value">{strokeWidth}px</span>
          </div>
        )}
        {properties.has("fontFamily") && (
          <div className="dg-group" role="group" aria-label="Font">
            <FontFamily value={textStyle.fontFamily} isMixed={mixed.has("fontFamily")} onChange={(fontFamily) => set({ fontFamily })} />
            <FontSize value={textStyle.fontSize} isMixed={mixed.has("fontSize")} on={gestures.on("fontSize")} onChange={(fontSize) => set({ fontSize }, gestures.of("fontSize"))} />
          </div>
        )}
        <div className="dg-spring" />
        {has("markerLook") && (
          <div className="dg-group">
            <button
              ref={markerButton}
              type="button"
              className="dg-btn"
              aria-label="Marker look"
              title="Marker look"
              aria-haspopup="dialog"
              aria-expanded={opened === "markerLook"}
              onClick={() => opens("markerLook")(opened !== "markerLook")}
            >
              <MarkerFxIcon />
              <span className="dg-hide-sm">Marker look</span>
            </button>
          </div>
        )}
        {/* Six buttons where they fit, else one that opens them. */}
        {has("arrange") && (
          <>
            <div className="dg-group dg-hide-md dg-hide-short">
              <ArrangeControls controller={controller} />
            </div>
            <div className="dg-group dg-only-md">
              <button
                ref={arrangeButton}
                type="button"
                className="dg-btn dg-btn-icon"
                aria-label="Arrange"
                title="Arrange"
                aria-haspopup="dialog"
                aria-expanded={opened === "arrange"}
                onClick={() => opens("arrange")(opened !== "arrange")}
              >
                <ArrangeFrontIcon />
              </button>
            </div>
          </>
        )}
        {endSlot}
      </div>
      {/* Beside the strip, not in it: over everything else in the shell. Always there, so that they fade out too. */}
      {popoverOf("fill", fillWell)}
      {popoverOf("stroke", strokeWell)}
      {showMarkerControls && (
        <Popover padded open={opened === "markerLook"} onOpenChange={opens("markerLook")} anchorRef={markerButton} shellRef={shellRef} placement="bottom-end" ariaLabel="Marker look">
          <MarkerLook value={controller.markerSettings} onChange={controller.setMarkerSettings} onReset={controller.resetMarker} />
        </Popover>
      )}
      {/* (gone with its button, where a studio that grew has the six in the strip) */}
      <Popover className="dg-only-md" open={opened === "arrange"} onOpenChange={opens("arrange")} anchorRef={arrangeButton} shellRef={shellRef} placement="bottom-end" ariaLabel="Arrange">
        <ArrangeControls controller={controller} />
      </Popover>
    </>
  );
}
