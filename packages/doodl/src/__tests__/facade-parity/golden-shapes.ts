/**
 * The shapes of the golden saved-state files (`__fixtures__/golden/doodl.state/`):
 * one of every built-in kind, with the optional fields a host really stores
 * (shadow, outline, dash, corner radius, an anchor, a region's detection
 * metadata, non-ASCII text, fractional and negative numbers).
 *
 * They are the INPUT of the generator (`golden-state.test.ts` with
 * `UPDATE_GOLDEN=1`): the golden files are what develop's serializer writes
 * for them, not what this file says. The test also checks that every shape
 * here is valid, so a change to a validator that drops one of them is seen.
 */

import type { DrawShape } from "../../shapes";

/** The frozen clock of every golden file */
export const GOLDEN_NOW = "2026-12-06T09:30:00.000Z";

export const GOLDEN_SHAPES = [
  {
    id: "shape-1796500000000-rect001",
    type: "rect",
    x: 10,
    y: 20,
    width: 100,
    height: 40.5,
    style: {
      fill: "#2f6df6",
      fillOpacity: 0.18,
      stroke: "#2f6df6",
      strokeWidth: 2,
      strokeOpacity: 1,
      blendMode: "normal",
      cornerRadius: 4,
      strokeAlign: "inside",
      strokeDash: [6, 3],
      strokeDashOffset: 1.5,
      shadow: { color: "#00000055", blur: 4, offsetX: 1, offsetY: 2 },
    },
  },
  {
    id: "shape-1796500000001-ellp001",
    type: "ellipse",
    cx: 200,
    cy: 80.25,
    rx: 50,
    ry: 30,
    style: {
      stroke: "#e53935",
      strokeWidth: 2,
      screenSpaceStroke: true,
      outline: { stroke: "#ffffff", strokeWidth: 1, offset: 2, style: "corner-bracket", armLength: 8 },
    },
  },
  {
    id: "shape-1796500000002-poly001",
    type: "polygon",
    points: [
      { x: 300, y: 20 },
      { x: 360, y: 60 },
      { x: 320, y: 110.75 },
      { x: 290, y: 70 },
    ],
    style: { fill: "#43a047", fillOpacity: 0.25, stroke: "#2e7d32", strokeWidth: 3, strokeLineJoin: "round" },
  },
  {
    id: "shape-1796500000003-free001",
    type: "freehand",
    points: [
      { x: 10, y: 200 },
      { x: 40, y: 220.5 },
      { x: 90, y: 190 },
      { x: 130, y: 205.125 },
    ],
    closed: false,
    style: { stroke: "#000000", strokeWidth: 3, strokeLineCap: "round", strokeLineJoin: "round" },
  },
  {
    id: "shape-1796500000004-free002",
    type: "freehand",
    points: [
      { x: 150, y: 200 },
      { x: 190, y: 200 },
      { x: 190, y: 240 },
    ],
    closed: false,
    pathMode: "linear",
    style: { stroke: "#6a1b9a", strokeWidth: 2 },
  },
  {
    id: "shape-1796500000005-free003",
    type: "freehand",
    points: [
      { x: 220, y: 150 },
      { x: 280, y: 160 },
      { x: 270, y: 190 },
    ],
    closed: true,
    style: { fill: "#FFEB3B", fillOpacity: 0.3, stroke: "none", strokeWidth: 0, blendMode: "multiply" },
  },
  {
    id: "shape-1796500000006-text001",
    type: "text",
    text: "Sample note: Ünïcode ✓ 日本語 \"quoted\"",
    x: 220,
    y: 250.5,
    fontSize: 16,
    fontFamily: "Georgia, serif",
    fontWeight: "bold",
    fontStyle: "italic",
    textAlign: "left",
    textBaseline: "top",
    maxWidth: 160,
    rotation: -12.5,
    style: { fill: "#000000", fillOpacity: 1, stroke: "none", strokeWidth: 0 },
  },
  {
    id: "shape-1796500000007-thl0001",
    type: "text-highlight",
    rects: [
      { x: 72, y: 144, width: 210, height: 14 },
      { x: 72, y: 160, width: 96, height: 14 },
    ],
    text: "Sample sentence that wraps onto a second line.",
    anchor: { containerId: "page-1", startOffset: 0, endOffset: 46 },
    style: { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0, blendMode: "multiply" },
  },
  {
    id: "shape-1796500000008-regn001",
    type: "region",
    rects: [{ x: 300, y: 250, width: 80, height: 20 }],
    metadata: {
      group: "text",
      kind: "email",
      label: "contact",
      confidence: 0.875,
      detectedText: "a@b.example",
      isNumeric: false,
      language: "en",
    },
    style: { fill: "#FF9800", fillOpacity: 0.15, stroke: "#FF9800", strokeWidth: 2, blendMode: "multiply" },
  },
] as unknown as DrawShape[];
