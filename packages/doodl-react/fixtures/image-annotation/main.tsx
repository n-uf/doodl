/**
 * Try `<ImageAnnotation>` by hand: draw on the image, resize the box with the
 * slider, zoom, and watch the saved shapes (image pixels) stay the same.
 */

import type { DrawShape, DrawTool } from "@n-uf/doodl";
import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ImageAnnotation } from "../../src/image-annotation";

const NAT_W = 1200;
const NAT_H = 800;

/** A 1200x800 test picture: a grid every 100 px, labelled with image pixels. */
function makeImage(): string {
  const canvas = document.createElement("canvas");
  canvas.width = NAT_W;
  canvas.height = NAT_H;
  const ctx = canvas.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 0, NAT_W, NAT_H);
  sky.addColorStop(0, "#cfe8ff");
  sky.addColorStop(1, "#ffe9c7");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, NAT_W, NAT_H);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.font = "16px system-ui, sans-serif";
  for (let x = 0; x <= NAT_W; x += 100) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, NAT_H);
    ctx.stroke();
    ctx.fillText(String(x), x + 4, 18);
  }
  for (let y = 100; y <= NAT_H; y += 100) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(NAT_W, y + 0.5);
    ctx.stroke();
    ctx.fillText(String(y), 4, y - 4);
  }
  return canvas.toDataURL("image/png");
}

const TOOLS: DrawTool[] = ["select", "rect", "ellipse", "freehand", "text"];

function App(): React.ReactElement {
  const src = useMemo(makeImage, []);
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [tool, setTool] = useState<DrawTool>("rect");
  const [boxWidth, setBoxWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [readOnly, setReadOnly] = useState(false);

  return (
    <>
      <p>
        <strong>ImageAnnotation</strong>: marks are saved in image pixels ({NAT_W}x{NAT_H}), whatever size the
        image is shown at.
      </p>
      <p style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        {TOOLS.map((t) => (
          <button
            key={t}
            data-testid={`tool-${t}`}
            onClick={() => setTool(t)}
            style={{ fontWeight: t === tool ? 700 : 400 }}
          >
            {t}
          </button>
        ))}
        <label>
          box width {boxWidth}px{" "}
          <input
            data-testid="box-width"
            type="range"
            min={120}
            max={1000}
            value={boxWidth}
            onChange={(e) => setBoxWidth(Number(e.target.value))}
          />
        </label>
        <label>
          zoom {zoom}{" "}
          <input
            data-testid="zoom"
            type="range"
            min={0.5}
            max={3}
            step={0.25}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </label>
        <label>
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} /> read only
        </label>
        <button onClick={() => setShapes([])}>clear</button>
      </p>
      <div style={{ width: boxWidth, overflow: "auto", background: "#fff", outline: "1px solid #bbb" }}>
        <ImageAnnotation
          src={src}
          alt="A labelled grid, 1200 by 800 pixels"
          shapes={shapes}
          onShapesChange={setShapes}
          tool={tool}
          readOnly={readOnly}
          zoom={zoom}
          style={{ stroke: "#e11d48", strokeWidth: 4, fill: "none" }}
        />
      </div>
      <pre data-testid="shapes" style={{ maxHeight: 220, overflow: "auto", background: "#fff", padding: 8 }}>
        {JSON.stringify(
          shapes.map((s) => {
            const { style: _style, ...rest } = s as unknown as Record<string, unknown>;
            return rest;
          }),
          null,
          1,
        )}
      </pre>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
