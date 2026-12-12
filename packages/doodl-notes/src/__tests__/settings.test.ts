import { describe, expect, it } from "vitest";
import { SETTINGS_KEY, loadSettings, saveSettings } from "../settings";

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
