import { describe, expect, it } from "vitest";
import { DEFAULT_MARKER_SETTINGS } from "../../shapes/text-highlight/render";
import { fakeView, makeDoc, record } from "./helpers";

describe("marker settings per document", () => {
  it("a document has none of its own unless it is given some: it uses the page-wide default", () => {
    expect(makeDoc().doc.markerSettings).toBeUndefined();
  });

  it("the markerSettings option is a partial over the defaults", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4, edgeSegments: 12 } });
    expect(doc.markerSettings).toEqual({
      ...DEFAULT_MARKER_SETTINGS,
      waveAmplitude: 4,
      edgeSegments: 12,
    });
  });

  it("setMarkerSettings merges a partial over the document's own settings", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4 } });
    doc.setMarkerSettings({ endTaper: 0.6 });
    expect(doc.markerSettings).toEqual({
      ...DEFAULT_MARKER_SETTINGS,
      waveAmplitude: 4,
      endTaper: 0.6,
    });
  });

  it("the first setMarkerSettings merges over the defaults, not over the page-wide default", () => {
    const { doc } = makeDoc();
    doc.setMarkerSettings({ endTaper: 0.6 });
    expect(doc.markerSettings).toEqual({ ...DEFAULT_MARKER_SETTINGS, endTaper: 0.6 });
  });

  it("two documents keep their own settings", () => {
    const a = makeDoc().doc;
    const b = makeDoc().doc;
    a.setMarkerSettings({ glowExpand: 3 });
    expect(a.markerSettings?.glowExpand).toBe(3);
    expect(b.markerSettings).toBeUndefined();
    b.setMarkerSettings({ glowExpand: 5 });
    expect(a.markerSettings?.glowExpand).toBe(3);
  });

  it("undefined goes back to the page-wide default", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4 } });
    const events = record(doc, ["markerSettingsChange"]);
    doc.setMarkerSettings(undefined);
    expect(doc.markerSettings).toBeUndefined();
    expect(events.log).toEqual([["markerSettingsChange", undefined]]);
    doc.setMarkerSettings(undefined);
    expect(events.count("markerSettingsChange")).toBe(1);
  });

  it("a value that is not a finite number is ignored", () => {
    const { doc } = makeDoc();
    doc.setMarkerSettings({ waveAmplitude: Number.NaN, endTaper: "x" as never, glowExpand: 2 });
    expect(doc.markerSettings).toEqual({ ...DEFAULT_MARKER_SETTINGS, glowExpand: 2 });
  });

  it("fires markerSettingsChange with the new settings, only when something changed", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["markerSettingsChange"]);
    doc.setMarkerSettings({ glowExpand: 2 });
    expect(events.count("markerSettingsChange")).toBe(1);
    expect(events.log[0]?.[1]).toBe(doc.markerSettings);
    doc.setMarkerSettings({ glowExpand: 2 });
    doc.setMarkerSettings({});
    expect(events.count("markerSettingsChange")).toBe(1);
  });

  it("the same object is returned until the settings change", () => {
    const { doc } = makeDoc({ markerSettings: { glowExpand: 2 } });
    const a = doc.markerSettings;
    expect(doc.markerSettings).toBe(a);
    doc.setMarkerSettings({ glowExpand: 3 });
    expect(doc.markerSettings).not.toBe(a);
    expect(a?.glowExpand).toBe(2);
  });

  it("redraws every view of every page, before the event", () => {
    const { doc } = makeDoc();
    const v1 = fakeView();
    const v2 = fakeView();
    doc.attachView("1", v1);
    doc.attachView("2", v2);
    v1.invalidations = 0;
    v2.invalidations = 0;
    let seen = -1;
    doc.on("markerSettingsChange", () => {
      seen = v1.invalidations + v2.invalidations;
    });
    doc.setMarkerSettings({ glowExpand: 2 });
    expect([v1.invalidations, v2.invalidations]).toEqual([1, 1]);
    expect(seen).toBe(2);
    // no change, no redraw
    doc.setMarkerSettings({ glowExpand: 2 });
    expect([v1.invalidations, v2.invalidations]).toEqual([1, 1]);
  });

  it("is not part of the history or the marks", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["shapesChange", "change", "historyChange"]);
    doc.setMarkerSettings({ glowExpand: 2 });
    expect(doc.undoCount).toBe(0);
    expect(events.log).toEqual([]);
  });
});
