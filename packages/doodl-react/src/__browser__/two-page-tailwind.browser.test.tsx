/**
 * The two-page checks with Tailwind present.
 *
 * Tailwind's preflight (its reset: `box-sizing: border-box`, zeroed margins and
 * borders, `display: block` canvases, and so on) is imported into this page, and
 * then the whole two-page suite runs on it. Importing the suite file registers
 * its tests in this module, so each one runs once more with the reset applied.
 * The layout is inline style, so none of it may depend on, or break under, the
 * reset.
 */

import { describe, expect, it } from "vitest";
import "tailwindcss/preflight.css";
import "./two-page.browser.test";

describe("Tailwind is present", () => {
  it("the preflight reset applies to this page", () => {
    expect(getComputedStyle(document.body).boxSizing).toBe("border-box");
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    expect(getComputedStyle(canvas).display).toBe("block");
    canvas.remove();
  });
});
