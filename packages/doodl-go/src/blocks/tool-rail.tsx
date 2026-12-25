"use client";

import { ANNOTATION_TOOL_DEFINITIONS, type AnnotationToolId } from "@n-uf/doodl-react";
import { useLayoutEffect, useRef, type CSSProperties, type ReactElement, type RefObject } from "react";
import { FOLIO_TOOL_SECTIONS } from "../headless/palette";
import type { DoodleGoMode, StudioController } from "../headless/types";
import { RailToggleIcon, ToolIcon, TouchIcon } from "./icons";

export interface ToolRailProps {
  readonly controller: Pick<
    StudioController,
    "mode" | "tool" | "setTool" | "getToolStyle" | "textTouch" | "setTextTouch" | "toolRailExpanded" | "setToolRailExpanded"
  >;
  readonly className?: string;
}

/** The colour a tool draws in, as its icon shows it. `undefined`: it has none. */
function inkOf(tool: AnnotationToolId, { style, textStyle }: ReturnType<StudioController["getToolStyle"]>): string | undefined {
  if (tool === "select" || tool === "eraser" || tool === "text-erase") return undefined;
  const { fill, stroke } = style;
  const inks = tool === "text" ? [textStyle.color, fill] : tool === "text-highlight" || tool === "highlighter" ? [fill] : [stroke, fill];
  return inks.find((ink) => ink && ink !== "none");
}

/** The sections change places with the mode: each slides from where it was. */
function useSlide(rail: RefObject<HTMLElement | null>, mode: DoodleGoMode): void {
  const before = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const isStill = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const now = new Map<Element, number>();
    // (by layout, so one that is still sliding does not count from where it is seen)
    for (const section of rail.current!.children as Iterable<HTMLElement>) {
      const top = section.offsetTop;
      const dy = (before.current.get(section) ?? top) - top;
      now.set(section, top);
      // (`--dg-mid` and `--dg-ease`)
      if (dy && !isStill) section.animate?.([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    before.current = now;
  }, [rail, mode]);
}

/** The fifteen tools: text markup first to read a PDF, shapes first to draw. */
export function ToolRail({ controller, className }: ToolRailProps): ReactElement {
  const { mode, tool: activeTool, setTool, getToolStyle, textTouch, setTextTouch, toolRailExpanded, setToolRailExpanded } = controller;
  const rail = useRef<HTMLElement>(null);
  useSlide(rail, mode);
  const railLabel = toolRailExpanded ? "Collapse tools" : "Expand tools";
  return (
    <aside ref={rail} className={className ? `dg-tools ${className}` : "dg-tools"} role="toolbar" aria-label="Tools" aria-orientation="vertical">
      {FOLIO_TOOL_SECTIONS[mode].map(({ id: section, label: sectionLabel, tools }) => (
        <div key={section} className="dg-tool-section" role="group" aria-label={sectionLabel}>
          {tools.map((id) => {
            const { label, shortcut } = ANNOTATION_TOOL_DEFINITIONS.find((one) => one.id === id)!;
            return (
              <button
                key={id}
                type="button"
                className="dg-tool"
                aria-label={label}
                aria-pressed={activeTool === id}
                aria-keyshortcuts={shortcut}
                title={shortcut ? `${label} (${shortcut})` : label}
                style={{ "--dg-tool-ink": inkOf(id, getToolStyle(id)) } as CSSProperties}
                onClick={() => setTool(id)}
              >
                <ToolIcon tool={id} />
                <span className="dg-tool-name">{label}</span>
                {shortcut && <kbd className="dg-tool-key">{shortcut}</kbd>}
              </button>
            );
          })}
        </div>
      ))}
      <div className="dg-tool-section dg-touch-only">
        <button type="button" className="dg-tool" aria-label="Mark text by touch" title="Mark text by touch" aria-pressed={textTouch} onClick={() => setTextTouch(!textTouch)}>
          <TouchIcon />
          <span className="dg-tool-name">Touch</span>
        </button>
      </div>
      <div className="dg-tool-section dg-hide-md dg-hide-low dg-hide-coarse">
        <button
          type="button"
          className="dg-tool dg-hide-md dg-hide-low dg-hide-coarse"
          aria-label={railLabel}
          title={railLabel}
          aria-expanded={toolRailExpanded}
          onClick={() => setToolRailExpanded(!toolRailExpanded)}
        >
          <RailToggleIcon />
          <span className="dg-tool-name">Collapse</span>
        </button>
      </div>
    </aside>
  );
}
