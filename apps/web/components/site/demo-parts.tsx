"use client";

/**
 * Shared pieces of the live demos (loaded only inside the demo chunks, never by a page):
 * the toolbar, a size hook, the Doodl canvas over a sample text, a truncated JSON view with a Copy button.
 */

import {
  DEFAULT_SHAPE_STYLE,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  resolveBehavior,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
} from "@n-uf/doodl";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { Icon, type IconName } from "../studio/icons";
import { useScrollFade } from "./scroll-fade";
import "./demo.css";

/** The default look of the studio: blue ink with a light fill. */
export const BASE_STYLE: ShapeStyle = { ...DEFAULT_SHAPE_STYLE, stroke: "#2f6df6", fill: "#2f6df6", fillOpacity: 0.18, strokeWidth: 2 };

/** The style a tool draws with: the marker has its own, the others share the blue ink. */
export function styleForTool(tool: DrawTool): ShapeStyle {
  return tool === "text-highlight" ? { ...DEFAULT_TEXT_HIGHLIGHT_STYLE } : { ...BASE_STYLE };
}

/** Keep only the shapes that are part of the drawing (not the transient ones, like a ping). */
export function persistedOnly(shapes: DrawShape[]): DrawShape[] {
  return shapes.filter((s) => resolveBehavior(s.behavior).persisted);
}

// ── toolbar ───────────────────────────────────────────────────────────────

export interface ToolDef {
  id: DrawTool;
  icon: IconName;
  label: string;
}

export const TOOLS = {
  select: { id: "select", icon: "select", label: "Select" },
  rect: { id: "rect", icon: "rect", label: "Rectangle" },
  ellipse: { id: "ellipse", icon: "ellipse", label: "Ellipse" },
  freehand: { id: "freehand", icon: "freehand", label: "Freehand" },
  marker: { id: "text-highlight", icon: "marker", label: "Highlight text" },
  eraser: { id: "text-unhighlight", icon: "unmarker", label: "Erase highlight" },
} as const satisfies Record<string, ToolDef>;

export interface ToolbarProps {
  label: string;
  tools: readonly ToolDef[];
  tool: DrawTool;
  onTool: (tool: DrawTool) => void;
  canUndo: boolean;
  canRedo: boolean;
  canClear: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

/** The bar holds still; the row of tools in it scrolls sideways, with a soft edge, where it is wider than the bar. */
export function Toolbar(p: ToolbarProps): ReactElement {
  const row = useRef<HTMLDivElement | null>(null);
  useScrollFade(row);
  return (
    <div className="ds-demo-bar" role="toolbar" aria-label={p.label}>
      <div ref={row} className="ds-demo-tools ds-fade">
        {p.tools.map((t) => (
          <button key={t.id} type="button" className="ds-demo-btn" aria-pressed={p.tool === t.id} aria-label={t.label} title={t.label} onClick={() => p.onTool(t.id)}>
            <Icon name={t.icon} />
          </button>
        ))}
        <span className="ds-demo-sep" role="separator" aria-orientation="vertical" />
        <button type="button" className="ds-demo-btn" aria-label="Undo" title="Undo" disabled={!p.canUndo} onClick={p.onUndo}>
          <Icon name="undo" />
        </button>
        <button type="button" className="ds-demo-btn" aria-label="Redo" title="Redo" disabled={!p.canRedo} onClick={p.onRedo}>
          <Icon name="redo" />
        </button>
        <button type="button" className="ds-demo-btn" aria-label="Clear all" title="Clear all" disabled={!p.canClear} onClick={p.onClear}>
          <Icon name="trash" />
        </button>
      </div>
    </div>
  );
}

// ── measuring ─────────────────────────────────────────────────────────────

/** The content box of an element, kept current with a ResizeObserver; null until it is measured. */
export function useBox(ref: RefObject<HTMLElement | null>): { w: number; h: number } | null {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setBox((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

// ── copy ──────────────────────────────────────────────────────────────────

/** A read-only JSON view cut to `lines` lines (a "…" tail when longer) with a Copy button that copies all of it. */
export function JsonView({ json, lines = 24, label }: { json: string; lines?: number; label: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const all = json.split("\n");
  const shown = all.length > lines ? all.slice(0, lines).join("\n") + "\n…" : json;
  const copy = useCallback(() => {
    const done = () => {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    };
    try {
      void navigator.clipboard.writeText(json).then(done, () => undefined);
    } catch {
      /* no clipboard access: the button simply does nothing */
    }
  }, [json]);
  return (
    <div className="ds-demo-json">
      <button type="button" className="ds-demo-copy" onClick={copy} aria-label={`Copy ${label}`}>
        {copied ? "Copied" : "Copy"}
      </button>
      <pre tabIndex={0} aria-label={label}>
        {shown}
      </pre>
      <span className="ds-demo-sr" role="status">
        {copied ? "Copied to the clipboard" : ""}
      </span>
    </div>
  );
}

// ── the canvas over a text ────────────────────────────────────────────────

function SampleText(): ReactElement {
  return (
    <div className="ds-demo-text" data-text-layer="text-mode">
      <p className="ds-demo-text-h">Office move: second floor</p>
      <p>
        The move to the second floor starts on Monday. Please label every box with your name and desk number, and unplug
        your own equipment the evening before. Meeting rooms stay open until Wednesday noon. After that, book rooms from
        the new floor plan.
      </p>
    </div>
  );
}

/**
 * The toolbar and a real `<Doodl>` over a sample paragraph. The canvas is as big as its stage (it follows the
 * container). `onState` gets the instance's own `exportJSON()` string whenever the shapes change.
 */
export function DoodlBoard({ onState, className }: { onState?: (json: string) => void; className?: string }): ReactElement {
  const doodlRef = useRef<DoodlRef | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const box = useBox(stageRef);
  const [tool, setToolState] = useState<DrawTool>("select");
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [hist, setHist] = useState({ canUndo: false, canRedo: false });
  const onStateRef = useRef(onState);
  useEffect(() => {
    onStateRef.current = onState;
  });

  const setTool = useCallback((t: DrawTool) => {
    setToolState(t);
    doodlRef.current?.setTool(t);
    doodlRef.current?.setStyle(styleForTool(t));
  }, []);

  // The Doodl component never sizes its canvas buffer (it keeps the element's 300x150 default), so the buffer is
  // sized here whenever the stage changes. The instance shows up on the ref after the component's first re-render,
  // hence the retry (the empty style update triggers that re-render).
  const w = box?.w;
  const h = box?.h;
  useEffect(() => {
    if (!w || !h) return;
    let tries = 0;
    let raf = 0;
    const apply = () => {
      const d = doodlRef.current?.doodl;
      if (d) {
        d.setDimensions(w, h);
        onStateRef.current?.(doodlRef.current?.exportJSON() ?? "");
      } else {
        doodlRef.current?.setStyle({});
        if (tries++ < 60) raf = requestAnimationFrame(apply);
      }
    };
    apply();
    return () => cancelAnimationFrame(raf);
  }, [w, h]);

  const onShapesChange = useCallback((next: DrawShape[]) => {
    setShapes(persistedOnly(next));
    // the instance has applied the change by now; read its own JSON after this render
    requestAnimationFrame(() => onStateRef.current?.(doodlRef.current?.exportJSON() ?? ""));
  }, []);

  return (
    <div className={"ds-demo-board" + (className ? " " + className : "")}>
      <Toolbar
        label="Drawing tools"
        tools={[TOOLS.select, TOOLS.rect, TOOLS.ellipse, TOOLS.freehand, TOOLS.marker]}
        tool={tool}
        onTool={setTool}
        canUndo={hist.canUndo}
        canRedo={hist.canRedo}
        canClear={shapes.length > 0}
        onUndo={() => doodlRef.current?.undo()}
        onRedo={() => doodlRef.current?.redo()}
        onClear={() => doodlRef.current?.clear()}
      />
      <div ref={stageRef} className="ds-demo-stage ds-demo-paper" role="group" aria-label="Drawing area. Draw with a mouse, a finger or a pen.">
        {box && (
          <Doodl
            ref={doodlRef}
            width={box.w}
            height={box.h}
            initialTool="select"
            initialStyle={BASE_STYLE}
            backgroundColor="transparent"
            className="ds-demo-cv"
            withTextLayer
            textLayerClassName="ds-demo-layer"
            textLayerContent={<SampleText />}
            onShapesChange={onShapesChange}
            onHistoryChange={setHist}
          />
        )}
      </div>
    </div>
  );
}
