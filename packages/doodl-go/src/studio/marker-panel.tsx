"use client";

import type { OrganicMarkerSettings } from "@n-uf/doodl/shapes";
import React from "react";
import type { ThemeTokens } from "../tokens/themes";
import { Panel } from "../ui-blocks/panel";

/** The settings of `organicMarker` the panel has a slider for */
const SLIDERS = [
  { key: "waveAmplitude", label: "WAVE", min: 0, max: 5, step: 0.5 },
  { key: "edgeSegments", label: "EDGE", min: 2, max: 20, step: 1 },
  { key: "endTaper", label: "TAPER", min: 0, max: 1, step: 0.1 },
  { key: "capsuleRatio", label: "CAPS", min: 0, max: 1, step: 0.1 },
  { key: "glowOpacity", label: "GLOW", min: 0, max: 1, step: 0.1 },
  { key: "mainOpacity", label: "MAIN", min: 0, max: 1, step: 0.1 },
] as const satisfies readonly { key: keyof OrganicMarkerSettings; [field: string]: unknown }[];

export type MarkerConfig = Readonly<Record<(typeof SLIDERS)[number]["key"], number>>;

/** `organicMarker`'s own defaults */
export const DEFAULT_MARKER: MarkerConfig = {
  waveAmplitude: 1.5,
  edgeSegments: 8,
  endTaper: 0.3,
  capsuleRatio: 0.4,
  glowOpacity: 0.3,
  mainOpacity: 0.8,
};

/** How the studio's marker looks */
export function MarkerPanel({
  value,
  onChange,
  tokens: t,
  isDark,
}: {
  value: MarkerConfig;
  onChange: (value: MarkerConfig) => void;
  tokens: ThemeTokens;
  isDark: boolean;
}): React.ReactElement {
  return (
    <Panel title="MARKER FX" tokens={t} action={{ label: "RESET", onClick: () => onChange(DEFAULT_MARKER) }}>
      <div className="space-y-3">
        {SLIDERS.map(({ key, label, min, max, step }) => (
          <label key={key} className="flex items-center gap-2">
            <span className={`text-[9px] ${t.textDimmer} w-10`}>{label}</span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={value[key]}
              onChange={(e) => onChange({ ...value, [key]: parseFloat(e.target.value) })}
              className={`flex-1 h-0.5 ${isDark ? "bg-zinc-800" : "bg-stone-300"} appearance-none cursor-pointer
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-1.5 [&::-webkit-slider-thumb]:h-3
                ${isDark ? "[&::-webkit-slider-thumb]:bg-amber-400" : "[&::-webkit-slider-thumb]:bg-orange-500"} [&::-webkit-slider-thumb]:cursor-pointer`}
            />
            <span className={`text-[9px] ${t.textDimmer} tabular-nums w-7 text-right`}>{value[key].toFixed(step < 1 ? 1 : 0)}</span>
          </label>
        ))}
      </div>
    </Panel>
  );
}
