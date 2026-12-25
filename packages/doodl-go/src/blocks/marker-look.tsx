"use client";

import type { OrganicMarkerSettings } from "@n-uf/doodl/shapes";
import type { ReactElement } from "react";

export const DEFAULT_MARKER_SETTINGS: Required<OrganicMarkerSettings> = {
  waveAmplitude: 1.5,
  edgeSegments: 8,
  endTaper: 0.3,
  capsuleRatio: 0.4,
  glowOpacity: 0.3,
  mainOpacity: 0.8,
  centerOpacity: 0.5,
  glowExpand: 1,
  centerInset: 0.15,
};

const SLIDERS = [
  { key: "waveAmplitude", label: "Wave", min: 0, max: 5, step: 0.5 },
  { key: "edgeSegments", label: "Edge", min: 2, max: 20, step: 1 },
  { key: "endTaper", label: "Taper", min: 0, max: 1, step: 0.1 },
  { key: "capsuleRatio", label: "Capsule", min: 0, max: 1, step: 0.1 },
  { key: "glowOpacity", label: "Glow", min: 0, max: 1, step: 0.1 },
  { key: "mainOpacity", label: "Main", min: 0, max: 1, step: 0.1 },
] as const satisfies readonly {
  readonly key: keyof OrganicMarkerSettings;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}[];

export interface MarkerLookProps {
  readonly value: OrganicMarkerSettings;
  readonly onChange: (value: Required<OrganicMarkerSettings>) => void;
  readonly onReset?: () => void;
  readonly className?: string;
}

export function MarkerLook({ value, onChange, onReset, className }: MarkerLookProps): ReactElement {
  const resolved: Required<OrganicMarkerSettings> = {
    ...DEFAULT_MARKER_SETTINGS,
    ...value,
  };

  const handleReset = (): void => {
    if (onReset) {
      onReset();
    } else {
      onChange({ ...DEFAULT_MARKER_SETTINGS });
    }
  };

  return (
    <div className={className ? `dg-marker-look ${className}` : "dg-marker-look"}>
      <div className="dg-popover-head">
        <span className="dg-popover-title">Marker look</span>
        <button type="button" className="dg-btn" onClick={handleReset}>
          Reset
        </button>
      </div>
      {SLIDERS.map(({ key, label, min, max, step }) => {
        const current = resolved[key];
        return (
          <label key={key} className="dg-slider">
            <span className="dg-slider-label">{label}</span>
            <input
              type="range"
              className="dg-range"
              min={min}
              max={max}
              step={step}
              value={current}
              onChange={(e) => {
                const next = Number.parseFloat(e.target.value);
                if (Number.isFinite(next)) {
                  onChange({ ...resolved, [key]: next });
                }
              }}
            />
            <span className="dg-value">{current.toFixed(step < 1 ? 1 : 0)}</span>
          </label>
        );
      })}
    </div>
  );
}
