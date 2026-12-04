"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { MarkerSettings } from "@n-uf/doodl";
import { Icon } from "./icons";
import { PDF_SHORTCUTS, SHORTCUTS, type PanelTab, type StudioApi } from "./types";

const TABS: { id: PanelTab; label: string }[] = [
  { id: "data", label: "Data" },
  { id: "fx", label: "Marker FX" },
  { id: "keys", label: "Shortcuts" },
];

/** [key, label, min, max, step] */
const FX_ROWS: [keyof MarkerSettings, string, number, number, number][] = [
  ["waveAmplitude", "Wave", 0, 5, 0.5],
  ["edgeSegments", "Edge", 2, 20, 1],
  ["endTaper", "Taper", 0, 1, 0.1],
  ["capsuleRatio", "Caps", 0, 1, 0.1],
  ["glowOpacity", "Glow", 0, 1, 0.1],
  ["mainOpacity", "Main", 0, 1, 0.1],
];

/** The floating Data / Marker FX / Shortcuts panel. */
export function StudioPanel({ api }: { api: StudioApi }) {
  const open = api.panel !== null;
  const tab = api.panel;
  // `null` = mirror the live JSON; a string = what the visitor typed (until Import / Copy / a document switch)
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? api.json;

  useEffect(() => {
    setDraft(null);
  }, [api.doc]);

  const copy = () => {
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      /* clipboard unavailable */
    }
    api.toast("Copied the state JSON");
    setDraft(null);
  };

  const doImport = () => {
    const r = api.importJson(text);
    if (r.ok) {
      api.toast(r.dropped > 0 ? `Imported, ${r.dropped} shape${r.dropped === 1 ? "" : "s"} skipped` : "Imported");
      setDraft(null);
    } else {
      api.toast(r.message);
    }
  };

  const keys = api.doc === "pdf" ? [...SHORTCUTS, ...PDF_SHORTCUTS] : SHORTCUTS;

  return (
    <div className={open ? "panel on" : "panel"} id="panel" role="dialog" aria-label="Data and shortcuts">
      <div className="ptabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "on" : undefined}
            aria-pressed={tab === t.id}
            data-t={t.id}
            onClick={() => api.setPanel(t.id)}
          >
            {t.label}
          </button>
        ))}
        <button type="button" className="x" id="px" aria-label="Close" onClick={() => api.setPanel(null)}>
          <Icon name="close" />
        </button>
      </div>
      <div className="pbody">
        <div id="p-data" hidden={tab !== "data"}>
          <p className="dnote">The state of this document as JSON, live. Paste JSON here and press Import to load it.</p>
          <textarea
            className="json"
            id="json"
            spellCheck={false}
            aria-label="State JSON"
            value={text}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") api.setPanel(null);
              e.stopPropagation();
            }}
          />
          <div className="drow">
            <button type="button" id="copy" onClick={copy}>
              Copy
            </button>
            <button type="button" id="import" onClick={doImport}>
              Import
            </button>
          </div>
        </div>
        <div id="p-fx" hidden={tab !== "fx"}>
          <p className="fxnote">Shapes the highlighter strokes drawn with the Marker tool.</p>
          <div id="fxhost">
            <div className="fxh">
              <b>Marker effect</b>
              <button type="button" data-r onClick={api.resetFx}>
                Reset
              </button>
            </div>
            {FX_ROWS.map(([key, label, min, max, step]) => {
              const value = api.fx[key];
              return (
                <div className="srow" key={key}>
                  <label htmlFor={`fx-${key}`}>{label}</label>
                  <input
                    id={`fx-${key}`}
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    data-k={key}
                    value={value}
                    style={{ "--p": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
                    onChange={(e) => api.setFx(key, parseFloat(e.target.value))}
                  />
                  <output>{(+value).toFixed(step < 1 ? 1 : 0)}</output>
                </div>
              );
            })}
          </div>
        </div>
        <div id="p-keys" hidden={tab !== "keys"}>
          <div id="klist">
            {keys.map(([k, d]) => (
              <div className="krow" key={k}>
                <kbd>{k}</kbd>
                <span>{d}</span>
              </div>
            ))}
          </div>
          <p className="dnote lnote">
            The floating panels move by their background. Double-click one to put it back, or put them all back here.
          </p>
          <div className="drow lreset">
            <button type="button" id="resetLayout" onClick={api.resetLayout}>
              Reset panel positions
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
