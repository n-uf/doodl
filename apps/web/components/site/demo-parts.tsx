"use client";

/**
 * Shared pieces of the live demos (loaded only inside the demo chunks, never by a page):
 * the toolbar, a size hook, the Doodl canvas over a sample text, a truncated JSON view with a Copy button.
 */

import { DEFAULT_STYLE, HIGHLIGHT_STYLE, type ShapeStyle } from "@n-uf/doodl";
import { createAnnotationDocument, DoodlCanvas, useDocument, type AnnotationToolId } from "@n-uf/doodl-react";
import { serializeState } from "@n-uf/doodl/state";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { MARKER_RENDER_CONFIG } from "@/lib/marker";
import { Icon, type IconName } from "../studio/icons";
import { useScrollFade } from "./scroll-fade";
import "./demo.css";

/** The default look of the studio: blue ink with a light fill. */
export const BASE_STYLE: ShapeStyle = { ...DEFAULT_STYLE, stroke: "#2f6df6", fill: "#2f6df6", fillOpacity: 0.18, strokeWidth: 2 };

/** The style a tool draws with: the marker has its own, the others share the blue ink. */
export function styleForTool(tool: AnnotationToolId): ShapeStyle {
  return tool === "text-highlight" ? { ...HIGHLIGHT_STYLE, fillOpacity: 0.4 } : { ...BASE_STYLE };
}

/** The keys of a demo's canvas: the arrows stay the page's. */
export const DEMO_KEYS = { commands: ["undo", "redo", "delete", "escape"] as const };

// ── toolbar ───────────────────────────────────────────────────────────────

export interface ToolDef {
  id: AnnotationToolId;
  icon: IconName;
  label: string;
}

export const TOOLS = {
  select: { id: "select", icon: "select", label: "Select" },
  rect: { id: "rect", icon: "rect", label: "Rectangle" },
  ellipse: { id: "ellipse", icon: "ellipse", label: "Ellipse" },
  freehand: { id: "freehand", icon: "freehand", label: "Freehand" },
  marker: { id: "text-highlight", icon: "marker", label: "Highlight text" },
  eraser: { id: "text-erase", icon: "unmarker", label: "Erase highlight" },
} as const satisfies Record<string, ToolDef>;

export interface ToolbarProps {
  label: string;
  tools: readonly ToolDef[];
  tool: AnnotationToolId;
  onTool: (tool: AnnotationToolId) => void;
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
 * The toolbar and a real `<DoodlCanvas>` over a sample paragraph. The canvas is as big as its stage (it follows the
 * container). `onState` gets the document as JSON (the format of `@n-uf/doodl/state`) whenever it changes.
 */
export function DoodlBoard({ onState, className }: { onState?: (json: string) => void; className?: string }): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const box = useBox(stageRef);
  // the marker and the other tools draw in the style the toolbar gives them
  const [doc] = useState(() => createAnnotationDocument({ tool: "select", style: BASE_STYLE, toolColors: "document", renderConfig: MARKER_RENDER_CONFIG }));
  const { pages, tool } = useDocument(doc);
  const shapes = pages.get("main") ?? [];
  const onStateRef = useRef(onState);
  useEffect(() => {
    onStateRef.current = onState;
  });
  useEffect(() => onStateRef.current?.(JSON.stringify(serializeState(doc), null, 2)), [doc, pages]);

  const setTool = (t: AnnotationToolId) => {
    doc.setTool(t);
    doc.setStyle(styleForTool(t));
  };
  const clear = () => {
    doc.transact("Clear", (tx) => shapes.forEach((shape) => tx.remove(shape.id)), { origin: "user" });
  };

  return (
    <div className={"ds-demo-board" + (className ? " " + className : "")}>
      <Toolbar
        label="Drawing tools"
        tools={[TOOLS.select, TOOLS.rect, TOOLS.ellipse, TOOLS.freehand, TOOLS.marker]}
        tool={tool as AnnotationToolId}
        onTool={setTool}
        canUndo={doc.canUndo()}
        canRedo={doc.canRedo()}
        canClear={shapes.length > 0}
        onUndo={() => doc.undo()}
        onRedo={() => doc.redo()}
        onClear={clear}
      />
      <div ref={stageRef} className="ds-demo-stage ds-demo-paper" role="group" aria-label="Drawing area. Draw with a mouse, a finger or a pen.">
        {box && (
          <DoodlCanvas
            doc={doc}
            width={box.w}
            height={box.h}
            textTouch
            keyboard={DEMO_KEYS}
            backgroundColor="transparent"
            className="ds-demo-cv"
            withTextLayer
            textLayerClassName="ds-demo-layer"
            textLayerContent={<SampleText />}
          />
        )}
      </div>
    </div>
  );
}
