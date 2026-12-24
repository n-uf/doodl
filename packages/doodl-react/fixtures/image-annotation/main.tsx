/**
 * Try `<ImageAnnotation>` by hand: draw on the image, resize the box with the
 * slider, zoom, and watch the saved shapes (image pixels) stay the same.
 */

import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { AnnotationShape, AnnotationToolId } from "../../src/annotation-document";
import {
  ImageAnnotation,
  type ImageAnnotationLayout,
  type ImageCoordinateSpace,
} from "../../src/image-annotation";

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

/** The spaces to try; the last one is 5 % taller than the picture, to show `aspectMismatch`. */
const SPACES = {
  relative: "relative",
  pixels: "pixels",
  "explicit 1200 x 800": { width: 1200, height: 800 },
  "explicit 1000 x 700 (mismatch)": { width: 1000, height: 700 },
} as const satisfies Record<string, ImageCoordinateSpace>;

const TOOLS: AnnotationToolId[] = ["select", "rect", "ellipse", "arrow", "freehand", "text", "eraser"];

function App(): React.ReactElement {
  const src = useMemo(makeImage, []);
  const [shapes, setShapes] = useState<readonly AnnotationShape[]>([]);
  const [tool, setTool] = useState<AnnotationToolId>("rect");
  const [boxWidth, setBoxWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [readOnly, setReadOnly] = useState(false);
  const [capHeight, setCapHeight] = useState(false);
  const [layout, setLayout] = useState<ImageAnnotationLayout | null>(null);
  const [pinClicks, setPinClicks] = useState(0);
  const [spaceKey, setSpaceKey] = useState<keyof typeof SPACES>("relative");
  const [screenStrokes, setScreenStrokes] = useState(false);

  return (
    <>
      <p>
        <strong>ImageAnnotation</strong>: marks are saved in a coordinate space of their own (by default 1000 units
        wide, the same scale on both axes), whatever size or resolution the image is shown at. The picture here is{" "}
        {NAT_W}x{NAT_H} px.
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
          coordinateSpace{" "}
          <select
            data-testid="space"
            value={spaceKey}
            onChange={(e) => {
              setSpaceKey(e.target.value as keyof typeof SPACES);
              setShapes([]); // stored shapes belong to one space
            }}
          >
            {Object.keys(SPACES).map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={screenStrokes} onChange={(e) => setScreenStrokes(e.target.checked)} />{" "}
          strokeScaling screen (new marks keep their CSS px width)
        </label>
        <label>
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} /> read only
        </label>
        <label>
          <input type="checkbox" checked={capHeight} onChange={(e) => setCapHeight(e.target.checked)} /> maxHeight 250
        </label>
        <button onClick={() => setShapes([])}>clear</button>
      </p>
      <div style={{ width: boxWidth, overflow: "auto", background: "#fff", outline: "1px solid #bbb" }}>
        <ImageAnnotation
          src={src}
          alt="A labelled grid, 1200 by 800 pixels"
          coordinateSpace={SPACES[spaceKey]}
          annotationsLabel="Grid with your marks"
          shapes={shapes}
          onShapesChange={setShapes}
          tool={tool}
          readOnly={readOnly}
          zoom={zoom}
          maxHeight={capHeight ? 250 : undefined}
          onLayout={setLayout}
          strokeScaling={screenStrokes ? "screen" : "image"}
          shapeStyle={{ stroke: "#e11d48", strokeWidth: screenStrokes ? 3 : 4, fill: "none" }}
        >
          {/* A pin at the middle of the image, in space units: children are placed
              with the scale onLayout reports. The container takes no pointer
              events (so drawing goes through); the pin opts in. */}
          {layout ? (
            <button
              data-testid="pin"
              title="Pin at the middle of the space"
              onClick={() => setPinClicks((n) => n + 1)}
              style={{
                position: "absolute",
                left: (layout.space.width / 2) * layout.scale,
                top: (layout.space.height / 2) * layout.scale,
                width: 16,
                height: 16,
                padding: 0,
                borderRadius: "50%",
                border: "2px solid #fff",
                background: "#2563eb",
                transform: "translate(-50%, -50%)",
                pointerEvents: "auto",
                cursor: "pointer",
              }}
            />
          ) : null}
        </ImageAnnotation>
      </div>
      <p data-testid="layout">
        onLayout: space {layout ? `${layout.space.width} x ${layout.space.height}` : "-"} units, natural{" "}
        {layout ? `${layout.natural.width} x ${layout.natural.height}` : "-"} px, scale{" "}
        {layout ? layout.scale.toFixed(4) : "-"} CSS px per unit, stage{" "}
        {layout ? `${layout.width}x${layout.height}` : "-"} CSS px, aspectMismatch{" "}
        {layout ? String(layout.aspectMismatch) : "-"}; pin clicked {pinClicks} times. Saved values below are in the
        space (2 decimals).
      </p>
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
