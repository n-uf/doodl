#!/usr/bin/env node
/**
 * Writes `__fixtures__/golden/doodl.state/release-26.11.1.json`: a saved
 * drawing exactly as the PUBLISHED @n-uf/doodl 26.11.1 writes it
 * (`exportJSON()`: `{ version, shapes, metadata }`, no `format`, no
 * `shapeVersion`), made by running that release's own code, not by hand.
 *
 *   npm pack @n-uf/doodl@26.11.1          (in an empty scratch directory)
 *   tar -xzf n-uf-doodl-26.11.1.tgz
 *   node packages/doodl/scripts/write-golden-26.11.1.mjs <scratch>/package/dist/index.mjs
 *
 * The clock is frozen at the golden time of the develop files. The shapes are
 * made with 26.11.1's own factories (ids fixed), so their fields are the ones
 * that release stored. The file is `exportJSON()` plus one final newline.
 *
 * Needs jsdom (a devDependency of this package); the release has no canvas
 * requirement beyond a 2D context, which is a no-op proxy here.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const distArg = process.argv[2];
if (!distArg) {
  console.error("usage: write-golden-26.11.1.mjs <path to the unpacked 26.11.1 dist/index.mjs>");
  process.exit(64);
}
const out = path.resolve(here, "../__fixtures__/golden/doodl.state/release-26.11.1.json");

// The frozen clock (the same instant as the develop golden files)
const NOW = "2026-12-06T09:30:00.000Z";
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [NOW]));
  }
  static now() {
    return new RealDate(NOW).getTime();
  }
};

const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><body></body>");
for (const key of ["window", "document", "HTMLElement", "HTMLCanvasElement", "Element", "Node", "navigator"]) {
  Object.defineProperty(globalThis, key, { value: dom.window[key] ?? dom.window, configurable: true, writable: true });
}
globalThis.window = dom.window;
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => undefined;

const ctx = new Proxy(
  {},
  {
    get(_t, prop) {
      if (prop === "getTransform") return () => ({ a: 1, d: 1 });
      if (prop === "measureText") return (t) => ({ width: String(t).length * 8 });
      return () => undefined;
    },
    set: () => true,
  }
);
const canvas = dom.window.document.createElement("canvas");
canvas.width = 800;
canvas.height = 600;
canvas.getContext = () => ctx;
dom.window.document.body.appendChild(canvas);

const api = await import(pathToFileURL(path.resolve(distArg)).href);
const { createDoodl, createRectShape, createEllipseShape, createPolygonShape, createFreehandShape, createTextShape, createTextHighlightShape } = api;

const withId = (shape, id) => ({ ...shape, id });
const style = { fill: "#2f6df6", fillOpacity: 0.18, stroke: "#2f6df6", strokeWidth: 2, strokeOpacity: 1, blendMode: "normal" };

const shapes = [
  withId(createRectShape(10, 20, 100, 40.5, style), "shape-1794000000000-rect001"),
  withId(createEllipseShape(200, 80.25, 50, 30, { stroke: "#e53935", strokeWidth: 2 }), "shape-1794000000001-ellp001"),
  withId(
    createPolygonShape(
      [
        { x: 300, y: 20 },
        { x: 360, y: 60 },
        { x: 320, y: 110.75 },
      ],
      { fill: "#43a047", fillOpacity: 0.25, stroke: "#2e7d32", strokeWidth: 3 }
    ),
    "shape-1794000000002-poly001"
  ),
  withId(
    createFreehandShape(
      [
        { x: 10, y: 200 },
        { x: 40, y: 220.5 },
        { x: 90, y: 190 },
      ],
      false,
      { stroke: "#000000", strokeWidth: 3, strokeLineCap: "round" }
    ),
    "shape-1794000000003-free001"
  ),
  withId(
    createTextShape("Sample note: Ünïcode ✓", 220, 250.5, { fontSize: 16, fontFamily: "sans-serif" }),
    "shape-1794000000004-text001"
  ),
  withId(
    createTextHighlightShape(
      [
        { x: 72, y: 144, width: 210, height: 14 },
        { x: 72, y: 160, width: 96, height: 14 },
      ],
      "Sample sentence that wraps onto a second line.",
      { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0, blendMode: "multiply" },
      { containerId: "page-1", startOffset: 0, endOffset: 46 }
    ),
    "shape-1794000000005-thl0001"
  ),
  {
    id: "shape-1794000000006-regn001",
    type: "region",
    rects: [{ x: 300, y: 250, width: 80, height: 20 }],
    metadata: { group: "text", kind: "email", label: "contact" },
    style: { fill: "#FF9800", fillOpacity: 0.15, stroke: "#FF9800", strokeWidth: 2, blendMode: "multiply" },
  },
];

const doodl = createDoodl(canvas);
doodl.setShapes(shapes);
const text = doodl.exportJSON();
doodl.destroy();

const written = JSON.parse(text);
if (written.shapes.length !== shapes.length) throw new Error("26.11.1 dropped a shape; check the bounds");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, text + "\n");
console.log(`wrote ${path.relative(process.cwd(), out)} (${written.shapes.length} shapes, keys: ${Object.keys(written).join(", ")})`);
