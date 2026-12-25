import { afterEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_KEY, homeSpot, loadSettings, saveSettings } from "../settings";

afterEach(() => void vi.unstubAllGlobals());

/** The window has just a localStorage: what is in it. */
function fakeWindow(options: { blocked?: boolean; initial?: string } = {}): Map<string, string> {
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
  vi.stubGlobal("window", win);
  return data;
}
/** The settings as they are read from this text. */
const read = (initial: string) => {
  fakeWindow({ initial });
  return loadSettings();
};

describe("the dark / light choice in the settings", () => {
  it("reads a boolean, dark or light", () => {
    expect(read('{"dark":true}')).toEqual({ dark: true });
    expect(read('{"dark":false,"keys":false}')).toEqual({ dark: false, keys: false });
  });

  it("counts a value of another kind as none, and keeps the rest", () => {
    for (const bad of ['"dark"', "1", "null", "{}", "[]"]) {
      expect(read(`{"dark":${bad},"hint":true}`)).toEqual({ hint: true });
    }
    expect(read("not json")).toEqual({});
  });

  it("is written over the rest, and a choice set to undefined is removed", () => {
    const data = fakeWindow({ initial: '{"hint":true,"dark":true}' });
    expect(saveSettings({ dark: undefined })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true });
    expect(saveSettings({ dark: false })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true, dark: false });
  });

  it("with storage blocked: reads none and says it could not write", () => {
    fakeWindow({ blocked: true });
    expect(loadSettings()).toEqual({});
    expect(saveSettings({ dark: true })).toBe(false);
  });
});

describe("the `tips` of the earlier key captions' switch, in the settings", () => {
  it("is ignored on reading, whatever it holds, and the rest is kept", () => {
    for (const old of ["false", "true", '"off"', "0", "null", "[]", "{}"]) {
      expect(read(`{"tips":${old},"keys":false,"hint":true}`)).toEqual({ keys: false, hint: true });
    }
  });

  it("is dropped by the next write, and the rest is kept", () => {
    const data = fakeWindow({ initial: '{"keys":true,"tips":false}' });
    expect(saveSettings({ hint: true })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ keys: true, hint: true });
  });
});

describe("the dock folded to a strip, in the settings", () => {
  it("reads min: true beside the rest", () => {
    expect(read('{"min":true,"hint":true}')).toEqual({ min: true, hint: true });
  });

  it("counts any other value of min as not folded, and keeps the rest", () => {
    for (const bad of ["false", '"yes"', "1", "null", "[]", "{}"]) {
      expect(read(`{"min":${bad},"hint":true}`)).toEqual({ hint: true });
    }
  });

  it("is written over the rest, and set to undefined is removed (the dock is back)", () => {
    const data = fakeWindow({ initial: '{"hint":true}' });
    expect(saveSettings({ min: true })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true, min: true });
    expect(saveSettings({ min: undefined })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ hint: true });
  });

  it("keeps the place of the dock while it is folded", () => {
    const dock = { corner: "bottom-right", dx: 40, dy: 120, up: true };
    const data = fakeWindow({ initial: JSON.stringify({ dock }) });
    saveSettings({ min: true });
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ dock, min: true });
    expect(loadSettings()).toEqual({ dock, min: true });
  });
});

describe("the dock's place with the flag that it stands up", () => {
  const place = { corner: "top-left" as const, dx: 16, dy: 40 };

  it("reads up: true with the place, and a place stored without it (before the bar could stand) as flat", () => {
    expect(read(JSON.stringify({ dock: { ...place, up: true } }))).toEqual({ dock: { ...place, up: true } });
    expect(read(JSON.stringify({ dock: place }))).toEqual({ dock: place });
  });

  it("counts any other value of up as flat, and keeps the place", () => {
    for (const bad of ['"yes"', "1", "false", "null", "[]"]) {
      expect(read(`{"dock":{"corner":"top-left","dx":16,"dy":40,"up":${bad}}}`)).toEqual({ dock: place });
    }
  });

  it("is written with the place, and a later place without it removes the flag", () => {
    const data = fakeWindow();
    expect(saveSettings({ dock: { ...place, up: true } })).toBe(true);
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ dock: { ...place, up: true } });
    expect(saveSettings({ dock: place })).toBe(true);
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
    fakeWindow({ initial: '{"dock":{"corner":"bottom-right","dx":16,"dy":16,"up":true,"mid":true}}' });
    expect(loadSettings()).toEqual({ dock: { corner: "bottom-right", dx: 16, dy: 16, up: true } });
  });
});
