"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ABOVE_CENTRE, ABOVE_CHIP, LEFT_CENTRE, popupRect } from "./floats/float-layout";
import { Icon } from "./icons";
import { safeBounds, safeInsets } from "./safe-area";
import { FONT_FAMILIES, INKS, TOOLS, type StudioApi } from "./types";
import { useEscape } from "./use-escape";
import { HANDHELD_QUERY, SIDEWAYS_QUERY } from "./use-media-query";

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

  // Desktop: the bar is one compact row (tools + a style chip); the style controls open in a popover of their own.
  // On a phone the same controls are the tray's always-visible row (CSS), and the chip is hidden; sideways the bar is the
  // left rail, with the chip at its foot and the controls in a strip beside it.
  const [styleOpen, setStyleOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  // the eraser has no style, so its popover cannot stay open
  const noStyle = api.tool === "text-unhighlight";
  const open = styleOpen && !noStyle;
  // the Text tool, or a selected note, shows the font controls
  const isNote = api.tool === "text" || api.selected?.shape.type === "text";
  useEffect(() => {
    if (noStyle) setStyleOpen(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [noStyle]);
  // another tool shows other groups (or none): a palette left open would hang on a swatch that is no longer there
  useEffect(() => {
    setPalFor(null); // eslint-disable-line react-hooks/set-state-in-effect
  }, [api.tool]);

  // Placed from where the bar is: above the chip of a horizontal bar, beside the chip of a vertical dock (flipped,
  // slid and cut to the card by @n-uf/placement). Re-placed every frame while open, so it follows a dragged bar.
  useEffect(() => {
    // sideways it is a strip beside the rail, placed by the CSS (a turn mounts the bar anew)
    if (!open || window.matchMedia(SIDEWAYS_QUERY).matches) return;
    let raf = 0;
    let lastKey = "";
    const place = () => {
      raf = requestAnimationFrame(place);
      const bar = barRef.current;
      const pop = popRef.current;
      const chip = chipRef.current;
      const card = bar?.closest<HTMLElement>(".card");
      if (!bar || !pop || !chip || !card || chip.offsetParent === null) return;
      const vert = bar.hasAttribute("data-vert");
      const cr = card.getBoundingClientRect();
      const a = chip.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      // nothing moved, nothing to measure or write (the controls shown depend on the tool, so it is part of the key)
      const key = [vert, bar.dataset.t, cr.left, cr.top, cr.width, cr.height, a.left, a.top, a.width, a.height, br.left, br.top, pop.offsetWidth, pop.offsetHeight].join();
      if (key === lastKey) return;
      lastKey = key;
      pop.style.maxHeight = "";
      pop.toggleAttribute("data-stack", vert);
      if (!vert && pop.offsetWidth > cr.width - 2 * POPUP_MARGIN) pop.setAttribute("data-stack", "");
      const size = { w: pop.offsetWidth, h: pop.offsetHeight };
      const r = popupRect(
        { x: a.left, y: a.top, w: a.width, h: a.height },
        size,
        { x: cr.left + POPUP_MARGIN, y: cr.top + POPUP_MARGIN, w: cr.width - 2 * POPUP_MARGIN, h: cr.height - 2 * POPUP_MARGIN },
        vert ? LEFT_CENTRE : ABOVE_CHIP,
      );
      pop.style.left = `${Math.round(r.x - br.left)}px`;
      pop.style.top = `${Math.round(r.y - br.top)}px`;
      if (r.h < size.h) pop.style.maxHeight = `${Math.floor(r.h)}px`;
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.("#bar,#pal")) setStyleOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  // (the palette over it takes Escape first)
  useEscape(
    open,
    () => {
      // the popover is about to disappear: keep the keyboard user on the chip that opened it
      if (popRef.current?.contains(document.activeElement)) chipRef.current?.focus({ preventScroll: true });
      setStyleOpen(false);
    },
    { places: () => [popRef.current] },
  );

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
    // a vertical dock has its palette beside the swatch (left, flipped right), a horizontal bar above it (flipped below)
    // inside the card on a desktop (where the bar floats), inside the window on a phone (where it is the tray or the rail)
    const phone = window.matchMedia(HANDHELD_QUERY).matches;
    const card = phone ? null : anchor.closest<HTMLElement>(".card");
    const vert = !!card && !!anchor.closest("#bar")?.hasAttribute("data-vert");
    const cb = card?.getBoundingClientRect();
    const bounds = cb
      ? { x: cb.left + POPUP_MARGIN, y: cb.top + POPUP_MARGIN, w: cb.width - 2 * POPUP_MARGIN, h: cb.height - 2 * POPUP_MARGIN }
      : safeBounds(window.innerWidth, window.innerHeight, safeInsets(anchor.closest("#studio") ?? anchor), POPUP_MARGIN);
    // on a phone it opens above the whole panel (the text line and the opened text stand above the swatches), or strip
    const under = phone ? (anchor.closest(".tbox") ?? anchor.closest(".brow")) : null;
    const top = under?.getBoundingClientRect().top ?? a.top;
    const r = popupRect({ x: a.left, y: top, w: a.width, h: a.bottom - top }, natural, bounds, vert ? LEFT_CENTRE : ABOVE_CENTRE);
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
    <div className={open ? "bar open" : "bar"} id="bar" data-vert="" data-t={api.tool} data-note={isNote ? "" : undefined} ref={barRef}>
      <ToolPins api={api} id="pins" />
      <button
        type="button"
        className="schip"
        id="schip"
        ref={chipRef}
        aria-label="Style: colour, fill, width, opacity"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="stylepop"
        disabled={noStyle}
        onClick={() => setStyleOpen((o) => !o)}
      >
        <i className={lined ? "d" : "d none"} style={{ "--c": lined ? stroke : "transparent" } as CSSProperties} />
        <i className={filled ? "d df" : "d df none"} style={{ "--c": filled ? fill : "transparent" } as CSSProperties} />
        <span className="w">{width} px</span>
        <Icon name="chevup" />
      </button>
      <div className="brow" id="stylepop" role="group" aria-label="Style" ref={popRef}>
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
            <span className="lt">{api.tool === "text" ? "Text colour" : "Fill"}</span>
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
        {isNote && (
          <>
            <div className="bg fnt">
              <label htmlFor="rf">
                <span className="lt">Font</span>
              </label>
              <select
                id="rf"
                value={FONT_FAMILIES.some((f) => f.family === api.textStyle.family) ? api.textStyle.family : ""}
                onChange={(e) => api.setTextStyle({ family: e.target.value })}
                aria-label="Font"
              >
                {!FONT_FAMILIES.some((f) => f.family === api.textStyle.family) && <option value="">{api.textStyle.family.split(",")[0]}</option>}
                {FONT_FAMILIES.map((f) => (
                  <option key={f.label} value={f.family} style={{ fontFamily: f.family }}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="bg fsz">
              <label htmlFor="rs">
                <span className="lt">Size</span>
              </label>
              <input
                id="rs"
                type="range"
                min={10}
                max={72}
                value={api.textStyle.size}
                style={track(api.textStyle.size, 10, 72)}
                onChange={(e) => api.setTextStyle({ size: Number(e.target.value) })}
              />
              <output id="os">{Math.round(api.textStyle.size)} px</output>
            </div>
          </>
        )}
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
