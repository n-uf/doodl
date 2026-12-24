import { describe, expect, it } from "vitest";
import { SETTINGS_KEY, homeSpot, loadSettings, saveSettings } from "../settings";

/** A window with just a localStorage. */
function fakeWindow(options: { blocked?: boolean; initial?: string } = {}): { win: Window; data: Map<string, string> } {
  const data = new Map<string, string>();
  if (options.initial !== undefined) data.set(SETTINGS_KEY, options.initial);
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
  const win = {} as Record<string, unknown>;
  Object.defineProperty(win, "localStorage", {
    get() {
      if (options.blocked) throw new Error("SecurityError");
      return storage;
    },
  });
  return { win: win as unknown as Window, data };
}

describe("the dark / light choice in the settings", () => {
  it("reads a boolean, dark or light", () => {
    expect(loadSettings(fakeWindow({ initial: '{"dark":true}' }).win)).toEqual({ dark: true });
    expect(loadSettings(fakeWindow({ initial: '{"dark":false,"keys":false}' }).win)).toEqual({ dark: false, keys: false });
  });

  it("counts a value of another kind as none, and keeps the rest", () => {
    for (const bad of ['"dark"', "1", "null", "{}", "[]"]) {
      expect(loadSettings(fakeWindow({ initial: `{"dark":${bad},"hint":true}` }).win)).toEqual({ hint: true });
    }
    expect(loadSettings(fakeWindow({ initial: "not json" }).win)).toEqual({});
  });

  it("is written over the rest, and a choice set to undefined is removed", () => {
    const { win, data } = fakeWindow({ initial: '{"hint":true,"dark":true}' });
    expect(saveSettings(win, { dark: undefined })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true });
    expect(saveSettings(win, { dark: false })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true, dark: false });
  });

  it("with storage blocked: reads none and says it could not write", () => {
    const { win } = fakeWindow({ blocked: true });
    expect(loadSettings(win)).toEqual({});
    expect(saveSettings(win, { dark: true })).toBe(false);
  });
});

describe("the `tips` of the earlier key captions' switch, in the settings", () => {
  it("is ignored on reading, whatever it holds, and the rest is kept", () => {
    for (const old of ["false", "true", '"off"', "0", "null", "[]", "{}"]) {
      expect(loadSettings(fakeWindow({ initial: `{"tips":${old},"keys":false,"hint":true}` }).win)).toEqual({ keys: false, hint: true });
    }
  });

  it("is dropped by the next write, and the rest is kept", () => {
    const { win, data } = fakeWindow({ initial: '{"keys":true,"tips":false}' });
    expect(saveSettings(win, { hint: true })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ keys: true, hint: true });
  });
});

describe("the dock folded to a strip, in the settings", () => {
  it("reads min: true beside the rest", () => {
    expect(loadSettings(fakeWindow({ initial: '{"min":true,"hint":true}' }).win)).toEqual({ min: true, hint: true });
  });

  it("counts any other value of min as not folded, and keeps the rest", () => {
    for (const bad of ["false", '"yes"', "1", "null", "[]", "{}"]) {
      expect(loadSettings(fakeWindow({ initial: `{"min":${bad},"hint":true}` }).win)).toEqual({ hint: true });
    }
  });

  it("is written over the rest, and set to undefined is removed (the dock is back)", () => {
    const { win, data } = fakeWindow({ initial: '{"hint":true}' });
    expect(saveSettings(win, { min: true })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true, min: true });
    expect(saveSettings(win, { min: undefined })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true });
  });

  it("keeps the place of the dock while it is folded", () => {
    const dock = { corner: "bottom-right", dx: 40, dy: 120, up: true };
    const { win, data } = fakeWindow({ initial: JSON.stringify({ dock }) });
    saveSettings(win, { min: true });
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ dock, min: true });
    expect(loadSettings(win)).toEqual({ dock, min: true });
  });
});

describe("the dock's place with the flag that it stands up", () => {
  const place = { corner: "top-left" as const, dx: 16, dy: 40 };

  it("reads up: true with the place, and a place stored without it (before the bar could stand) as flat", () => {
    expect(loadSettings(fakeWindow({ initial: JSON.stringify({ dock: { ...place, up: true } }) }).win)).toEqual({ dock: { ...place, up: true } });
    expect(loadSettings(fakeWindow({ initial: JSON.stringify({ dock: place }) }).win)).toEqual({ dock: place });
  });

  it("counts any other value of up as flat, and keeps the place", () => {
    for (const bad of ['"yes"', "1", "false", "null", "[]"]) {
      expect(loadSettings(fakeWindow({ initial: `{"dock":{"corner":"top-left","dx":16,"dy":40,"up":${bad}}}` }).win)).toEqual({ dock: place });
    }
  });

  it("is written with the place, and a later place without it removes the flag", () => {
    const { win, data } = fakeWindow();
    expect(saveSettings(win, { dock: { ...place, up: true } })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ dock: { ...place, up: true } });
    expect(saveSettings(win, { dock: place })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ dock: place });
  });
});

describe("the site's default place of the dock (`data-position`, the `position` option)", () => {
  it("is a corner, with the bar flat", () => {
    for (const corner of ["bottom-right", "bottom-left", "top-right", "top-left"]) expect(homeSpot(corner)).toEqual({ corner, dx: 16, dy: 16 });
  });

  it("is a side, with the bar standing in the middle, over that side's bottom corner", () => {
    for (const side of ["left", "right"]) expect(homeSpot(side)).toEqual({ corner: `bottom-${side}`, dx: 16, dy: 16, up: true, mid: true });
  });

  it("is the bottom right corner for any other value", () => {
    for (const other of [undefined, null, "", "top", "bottom", "middle", "Left", "bottom-middle", 7, {}]) {
      expect(homeSpot(other)).toEqual({ corner: "bottom-right", dx: 16, dy: 16 });
    }
  });

  it("a stored place says nothing of the middle: the person's place is never the start's", () => {
    const { win } = fakeWindow({ initial: '{"dock":{"corner":"bottom-right","dx":16,"dy":16,"up":true,"mid":true}}' });
    expect(loadSettings(win)).toEqual({ dock: { corner: "bottom-right", dx: 16, dy: 16, up: true } });
  });
});
