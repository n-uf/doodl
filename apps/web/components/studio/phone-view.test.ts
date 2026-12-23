import { describe, expect, it } from "vitest";
import { isPhoneViewPath, isPlainClick, leavesOnResize, phoneViewFor, showPhoneButton } from "./phone-view";

describe("the phone button", () => {
  it("shows in windows 1280 px and wider only", () => {
    expect(showPhoneButton(1279, false)).toBe(false);
    expect(showPhoneButton(1280, false)).toBe(true);
    expect(showPhoneButton(1920, false)).toBe(true);
  });

  it("never shows inside a frame", () => {
    expect(showPhoneButton(1920, true)).toBe(false);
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
