import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PHONE_VIEW_MIN_WIDTH, isPhoneViewPath, isPlainClick, isStroke, leavesOnResize, phoneViewFor } from "./phone-view";

describe("the small phone", () => {
  const css = readFileSync(join(__dirname, "phone-view.css"), "utf8");

  it("shows from the width the view needs, and never inside a frame", () => {
    expect(css).toContain(`@media (min-width:${PHONE_VIEW_MIN_WIDTH}px){\n.dl:not([data-framed]) .pp-small{display:block}`);
  });

  // The numbers of phone-view.css, against the dock as measured in a browser: its top is 226 px down the card in a
  // 900 px window and 96 px in a 640 px one, so 428 px high and centred.
  it.each([621, 640, 700, 760, 900, 1070, 1400])("keeps clear of the dock in a %i px high window", (height) => {
    const clamp = (min: number, v: number, max: number) => Math.min(max, Math.max(min, v));
    expect(css).toContain("--pp-h:clamp(72px,50dvh - var(--pv-dock,246px),114px)");
    expect(css).toContain("top:clamp(6px,50dvh - var(--pv-dock,246px) - 60px,12px)");
    const h = clamp(72, height / 2 - 246, 114);
    const top = clamp(6, height / 2 - 246 - 60, 12);
    const dock = (height - 20 - 428) / 2;
    expect(h * (54 / 114)).toBeGreaterThanOrEqual(34);
    // under 636 px even the smallest phone, moved up, has a little less than 10 px; never less than the floats' 8
    expect(dock - (top + h)).toBeGreaterThanOrEqual(height >= 640 ? 10 : 8);
  });
});

describe("a stroke", () => {
  it("is a press that travels; a click is not", () => {
    expect(isStroke({ x: 10, y: 10 }, { x: 12, y: 13 })).toBe(false);
    expect(isStroke({ x: 10, y: 10 }, { x: 40, y: 10 })).toBe(true);
  });
});

describe("the address", () => {
  it("is /phone, with or without a trailing slash", () => {
    expect(isPhoneViewPath("/phone")).toBe(true);
    expect(isPhoneViewPath("/phone/")).toBe(true);
    for (const other of ["/", "/phones", "/docs/phone", "/phone/x"]) expect(isPhoneViewPath(other)).toBe(false);
  });

  it("turns the view on in a wide window and is the plain home page in a narrow one", () => {
    expect(phoneViewFor("/phone", true)).toBe(true);
    expect(phoneViewFor("/phone", false)).toBe(false);
    expect(phoneViewFor("/", true)).toBe(false);
  });

  it("takes over a plain click only, so a new tab still opens", () => {
    const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
    expect(isPlainClick(plain)).toBe(true);
    for (const change of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      expect(isPlainClick({ ...plain, ...change })).toBe(false);
    }
  });
});

describe("a resize", () => {
  it("leaves the view when the window becomes too narrow, and never opens it", () => {
    expect(leavesOnResize(true, false)).toBe(true);
    expect(leavesOnResize(true, true)).toBe(false);
    expect(leavesOnResize(false, false)).toBe(false);
    expect(leavesOnResize(false, true)).toBe(false);
  });
});
