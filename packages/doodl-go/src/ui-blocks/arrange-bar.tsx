"use client";

import type { DoodlDocument } from "@n-uf/doodl";
import { useDocument, type AnnotationShape } from "@n-uf/doodl-react";
import React from "react";
import { rotateSelection } from "../arrange";
import type { ThemeTokens } from "../tokens/themes";

export interface ArrangeBarProps {
  doc: DoodlDocument<AnnotationShape>;
  tokens: ThemeTokens;
  className?: string;
}

const QUARTER = Math.PI / 2;

/** What can be done with the selection's place: its order, and quarter turns. Each click is a step of undo. */
export const ArrangeBar: React.FC<ArrangeBarProps> = ({ doc, tokens: t, className = "" }) => {
  const { selection, readOnly } = useDocument(doc);
  const { ids } = selection;
  const isOff = readOnly || !ids.length;
  const actions: [icon: string, title: string, run: () => void][] = [
    ["⤒", "Bring to front", () => doc.bringToFront(ids)],
    ["↑", "Bring forward", () => doc.bringForward(ids)],
    ["↓", "Send backward", () => doc.sendBackward(ids)],
    ["⤓", "Send to back", () => doc.sendToBack(ids)],
    ["↺", "Turn left by 90°", () => rotateSelection(doc, -QUARTER)],
    ["↻", "Turn right by 90°", () => rotateSelection(doc, QUARTER)],
  ];
  return (
    <div role="group" aria-label="Arrange" className={`flex items-center gap-1 ${className}`}>
      <span className={`text-[10px] ${t.textDim} mr-1`}>ARRANGE</span>
      {actions.map(([icon, title, run]) => (
        <button
          key={title}
          type="button"
          title={title}
          aria-label={title}
          disabled={isOff}
          onClick={run}
          className={`w-6 h-6 text-[12px] leading-none border ${t.border} transition-colors ${isOff ? "opacity-40 cursor-not-allowed" : `${t.borderHover} ${t.surfaceHover}`}`}
        >
          {icon}
        </button>
      ))}
    </div>
  );
};
