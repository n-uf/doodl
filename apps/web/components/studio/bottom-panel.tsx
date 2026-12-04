"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { popupRect } from "./floats/float-layout";
import { Icon } from "./icons";
import { INKS, TOOLS, type StudioApi } from "./types";

/** Space kept between the colour popover and the screen edge. */
const POPUP_MARGIN = 8;

const hex = (c: string) => c.replace("#", "");
const isNone = (c: string | undefined) => c === undefined || c === "none";

function Pins({ api }: { api: StudioApi }) {
  return (
    <>
      {TOOLS.map((t) => {
        const on = api.tool === t.id;
        return (
          <button
            key={t.id}
            className={on ? "pn on" : "pn"}
            data-t={t.id}
            data-tip={`${t.name} · ${t.key}`}
            aria-label={`${t.name} (${t.key})`}
            aria-pressed={on}
            onClick={() => api.setTool(t.id)}
          >
            <span className="ic">
              <Icon name={t.icon} />
            </span>
            <kbd>{t.key}</kbd>
          </button>
        );
      })}
    </>
  );
}

/** The eight tool buttons in the desktop bar. */
export function ToolPins({ api, id, className }: { api: StudioApi; id?: string; className?: string }) {
  return (
    <div className={className ?? "pins"} id={id} role="toolbar" aria-label="Tools">
      <Pins api={api} />
    </div>
  );
}

/** The tool row of the phone tray. */
export function ToolRow({ api }: { api: StudioApi }) {
  return (
    <div className="trow">
      <Pins api={api} />
    </div>
  );
}

type PalFor = "stroke" | "fill";

export function BottomPanel({ api }: { api: StudioApi }) {
  const { style } = api;
  const stroke = style.stroke ?? "none";
  const fill = style.fill ?? "none";
  const filled = !isNone(style.fill);
  const lined = !isNone(style.stroke);
  const width = style.strokeWidth ?? 2;
  const opacity = Math.round((style.fillOpacity ?? 1) * 100);

  const [palFor, setPalFor] = useState<PalFor | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight?: number } | null>(null);
  const [hexText, setHexText] = useState("");
  const palRef = useRef<HTMLDivElement>(null);
  const anchors = useRef<Record<PalFor, HTMLButtonElement | null>>({ stroke: null, fill: null });

  const cur = palFor === "stroke" ? stroke : fill;

  useEffect(() => {
    if (palFor) setHexText(isNone(cur) ? "" : hex(cur));
  }, [palFor, cur]);

  // Position the popover above its anchor (fixed, portalled out of the bar's backdrop-filter).
  useLayoutEffect(() => {
    if (!palFor) {
      setPos(null);
      return;
    }
    const pal = palRef.current;
    const anchor = anchors.current[palFor];
    if (!pal || !anchor) return;
    const a = anchor.getBoundingClientRect();
    // measure at its natural height: a cap left over from the other swatch would hide that it needs one
    const capped = pal.style.maxHeight;
    pal.style.maxHeight = "";
    const natural = { w: pal.offsetWidth, h: pal.offsetHeight };
    pal.style.maxHeight = capped;
    // above its swatch, centred; flips below near the top, slides at the sides, shrinks on a small screen
    const r = popupRect(
      { x: a.left, y: a.top, w: a.width, h: a.height },
      natural,
      { x: POPUP_MARGIN, y: POPUP_MARGIN, w: window.innerWidth - 2 * POPUP_MARGIN, h: window.innerHeight - 2 * POPUP_MARGIN },
    );
    setPos({ left: r.x, top: r.y, maxHeight: r.h < natural.h ? r.h : undefined });
    // keyboard users land on the current colour; the popover is visible by the next frame
    requestAnimationFrame(() => palRef.current?.querySelector<HTMLElement>(".grid button.on, .grid button")?.focus({ preventScroll: true }));
  }, [palFor]);

  // closing returns focus to the swatch that opened it
  const wasOpen = useRef<PalFor | null>(null);
  useEffect(() => {
    if (!palFor && wasOpen.current) anchors.current[wasOpen.current]?.focus({ preventScroll: true });
    wasOpen.current = palFor;
  }, [palFor]);

  useEffect(() => {
    if (!palFor) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.("#pal,#bLine,#bFill")) setPalFor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPalFor(null);
    };
    const onResize = () => setPalFor(null);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [palFor]);

  const toggle = (which: PalFor) => setPalFor((p) => (p === which ? null : which));
  const apply = (c: string) => api.setStyle(palFor === "stroke" ? { stroke: c } : { fill: c });

  const track = (v: number, min: number, max: number) => ({ "--p": `${((v - min) / (max - min)) * 100}%` }) as CSSProperties;

  const host = typeof document === "undefined" ? null : document.getElementById("studio");

  return (
    <div className="bar" id="bar">
      <ToolPins api={api} id="pins" />
      <div className="brow">
        <div className="bg">
          <label>
            <span className="lt">Line</span>
          </label>
          <button
            className={palFor === "stroke" ? "swb on" : "swb"}
            id="bLine"
            aria-label="Line colour"
            ref={(el) => {
              anchors.current.stroke = el;
            }}
            onClick={() => toggle("stroke")}
          >
            <i className={lined ? "sw" : "sw none"} id="swLine" style={{ "--c": lined ? stroke : "transparent" } as CSSProperties} />
            <span className="hex" id="hxLine">
              {lined ? hex(stroke) : "none"}
            </span>
          </button>
        </div>
        <div className="bg">
          <label>
            <span className="lt">Fill</span>
          </label>
          <button
            className={palFor === "fill" ? "swb on" : "swb"}
            id="bFill"
            aria-label="Fill colour"
            ref={(el) => {
              anchors.current.fill = el;
            }}
            onClick={() => toggle("fill")}
          >
            <i className={filled ? "sw" : "sw none"} id="swFill" style={{ "--c": filled ? fill : "transparent" } as CSSProperties} />
            <span className="hex" id="hxFill">
              {filled ? hex(fill) : "none"}
            </span>
          </button>
        </div>
        <div className="bg">
          <label htmlFor="rw">
            <span className="lt">Width</span>
            <svg className="li" viewBox="0 0 16 16" fill="none" stroke="currentColor">
              <path d="M1 3h14M1 7.5h14M1 12h14" strokeWidth="1" />
              <path d="M1 12h14" strokeWidth="3" />
            </svg>
          </label>
          <input
            id="rw"
            type="range"
            min={1}
            max={12}
            value={width}
            style={track(width, 1, 12)}
            onChange={(e) => api.setStyle({ strokeWidth: Number(e.target.value) })}
          />
          <output id="ow">{width} px</output>
        </div>
        <div className="bg">
          <label htmlFor="ro">
            <span className="lt">Opacity</span>
            <svg className="li" viewBox="0 0 16 16" fill="none" stroke="currentColor">
              <circle cx="8" cy="8" r="6" />
              <path d="M8 2a6 6 0 010 12z" fill="currentColor" />
            </svg>
          </label>
          <input
            id="ro"
            type="range"
            min={0}
            max={100}
            step={5}
            value={opacity}
            style={track(opacity, 0, 100)}
            onChange={(e) => api.setStyle({ fillOpacity: Number(e.target.value) / 100 })}
          />
          <output id="oo">{opacity}%</output>
        </div>
        <div className="seld" id="selinfo" hidden={!api.selected}>
          <span id="selname">{api.selected ? api.shapeLabel(api.selected.shape) : ""}</span>
          <button id="seldel" onClick={api.deleteSelected}>
            <span className="ic">
              <Icon name="trash" />
            </span>
            Delete
          </button>
        </div>
      </div>
      {palFor &&
        host &&
        createPortal(
          <div
            className="pal on"
            id="pal"
            role="dialog"
            aria-label="Colour"
            ref={palRef}
            style={{
              position: "fixed",
              left: pos?.left ?? 0,
              top: pos?.top ?? 0,
              maxHeight: pos?.maxHeight,
              overflowY: pos?.maxHeight ? "auto" : undefined,
              visibility: pos ? "visible" : "hidden",
            }}
          >
            <div className="grid" id="palgrid">
              {INKS.map((c) => (
                <button
                  key={c}
                  data-c={c}
                  className={c.toLowerCase() === cur.toLowerCase() ? "on" : undefined}
                  style={{ "--c": c } as CSSProperties}
                  aria-label={c}
                  onClick={() => apply(c)}
                />
              ))}
            </div>
            <div className="row">
              <input
                id="palhex"
                maxLength={7}
                spellCheck={false}
                aria-label="Hex colour"
                value={hexText}
                onChange={(e) => {
                  const t = e.target.value;
                  setHexText(t);
                  const v = "#" + t.replace("#", "");
                  if (/^#[0-9a-fA-F]{6}$/.test(v)) apply(v);
                }}
              />
              {palFor === "fill" && (
                <button
                  id="palnone"
                  onClick={() => {
                    api.setStyle({ fill: "none" });
                    setPalFor(null);
                  }}
                >
                  No fill
                </button>
              )}
            </div>
          </div>,
          host,
        )}
    </div>
  );
}
