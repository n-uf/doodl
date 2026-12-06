/**
 * The pointer each drawing tool shows over `<Doodl>`'s canvas (real Chromium): what the browser computes for the canvas,
 * not what the config says. The Pen (`freehand`) is a small ring, an SVG `url(...)` cursor with its hotspot at the
 * centre and the crosshair as its fallback; Rectangle, Ellipse, Polygon and Highlight keep the crosshair; Select the
 * arrow. A tool change back to the Pen puts the ring back.
 */

import { registerBuiltinShapes, type DrawTool } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";

registerBuiltinShapes();

const RING = /^url\("data:image\/svg\+xml,.*"\) 8 8, crosshair$/;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
};

let host: HTMLDivElement;
let root: Root;
const doodlRef = React.createRef<DoodlRef>();

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:400px;height:300px";
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root.render(<Doodl ref={doodlRef} width={400} height={300} initialTool="select" />));
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const cursorOf = async (tool: DrawTool): Promise<string> => {
  doodlRef.current!.setTool(tool);
  await nextFrames();
  return getComputedStyle(host.querySelector("canvas")!).cursor;
};

describe("the cursor of each tool on <Doodl>", () => {
  it("Pen (freehand): the ring, an SVG cursor with its hotspot at the centre and the crosshair as fallback", async () => {
    await nextFrames();
    expect(await cursorOf("freehand")).toMatch(RING);
  });

  it.each(["rect", "ellipse", "polygon", "highlight"] as const)("%s: the crosshair", async (tool) => {
    await nextFrames();
    expect(await cursorOf(tool)).toBe("crosshair");
  });

  it("Select: the arrow", async () => {
    await nextFrames();
    // (The core sets the cursor on a tool change, so leave Select first.)
    await cursorOf("rect");
    expect(await cursorOf("select")).toBe("default");
  });

  it("a tool chosen at creation (initialTool) has its cursor from the start", async () => {
    root.unmount();
    root = createRoot(host);
    flushSync(() => root.render(<Doodl ref={doodlRef} width={400} height={300} initialTool="freehand" />));
    await nextFrames();
    expect(getComputedStyle(host.querySelector("canvas")!).cursor).toMatch(RING);
  });

  it("going from another tool back to the Pen puts the ring back", async () => {
    await nextFrames();
    expect(await cursorOf("rect")).toBe("crosshair");
    expect(await cursorOf("freehand")).toMatch(RING);
    expect(await cursorOf("select")).toBe("default");
    expect(await cursorOf("freehand")).toMatch(RING);
  });
});
