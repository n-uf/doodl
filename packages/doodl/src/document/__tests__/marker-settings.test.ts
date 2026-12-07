import { describe, expect, it } from "vitest";
import { fakeView, makeDoc, record } from "./helpers";

describe("marker settings per document: only its own fields are stored", () => {
  it("a document has none of its own unless it is given some", () => {
    expect(makeDoc().doc.markerSettings).toBeNull();
  });

  it("the markerSettings option stores the fields it gives, and no others", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4, edgeSegments: 12 } });
    expect(doc.markerSettings).toEqual({ waveAmplitude: 4, edgeSegments: 12 });
  });

  it("setMarkerSettings adds to the document's own fields", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4 } });
    doc.setMarkerSettings({ endTaper: 0.6 });
    expect(doc.markerSettings).toEqual({ waveAmplitude: 4, endTaper: 0.6 });
  });

  it("a field set to null follows the default again; the others stay", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4, endTaper: 0.6 } });
    doc.setMarkerSettings({ waveAmplitude: null });
    expect(doc.markerSettings).toEqual({ endTaper: 0.6 });
    doc.setMarkerSettings({ endTaper: null });
    expect(doc.markerSettings).toBeNull();
  });

  it("null for all of it follows the page-wide default for every field", () => {
    const { doc } = makeDoc({ markerSettings: { waveAmplitude: 4 } });
    const events = record(doc, ["markerSettingsChange"]);
    doc.setMarkerSettings(null);
    expect(doc.markerSettings).toBeNull();
    expect(events.log).toEqual([["markerSettingsChange", null]]);
    doc.setMarkerSettings(null);
    expect(events.count("markerSettingsChange")).toBe(1);
  });

  it("two documents keep their own settings", () => {
    const a = makeDoc().doc;
    const b = makeDoc().doc;
    a.setMarkerSettings({ glowExpand: 3 });
    expect(a.markerSettings?.glowExpand).toBe(3);
    expect(b.markerSettings).toBeNull();
    b.setMarkerSettings({ glowExpand: 5 });
    expect(a.markerSettings?.glowExpand).toBe(3);
  });

  it("undefined from plain JS is ignored: no throw, nothing changes, no event", () => {
    const { doc } = makeDoc({ markerSettings: { glowExpand: 2 } });
    const events = record(doc, ["markerSettingsChange"]);
    expect(() => doc.setMarkerSettings(undefined as never)).not.toThrow();
    expect(doc.markerSettings).toEqual({ glowExpand: 2 });
    expect(events.count("markerSettingsChange")).toBe(0);
    const empty = makeDoc().doc;
    expect(() => empty.setMarkerSettings(undefined as never)).not.toThrow();
    expect(empty.markerSettings).toBeNull();
  });

  it("a value that is not a finite number is ignored", () => {
    const { doc } = makeDoc();
    doc.setMarkerSettings({ waveAmplitude: Number.NaN, endTaper: "x" as never, glowExpand: 2 });
    expect(doc.markerSettings).toEqual({ glowExpand: 2 });
    doc.setMarkerSettings({ glowExpand: Number.POSITIVE_INFINITY });
    expect(doc.markerSettings).toEqual({ glowExpand: 2 });
  });

  it("fires markerSettingsChange with the own fields, only when something changed", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["markerSettingsChange"]);
    doc.setMarkerSettings({ glowExpand: 2 });
    expect(events.count("markerSettingsChange")).toBe(1);
    expect(events.log[0]?.[1]).toBe(doc.markerSettings);
    doc.setMarkerSettings({ glowExpand: 2 });
    doc.setMarkerSettings({});
    doc.setMarkerSettings({ endTaper: null }); // not set: nothing to clear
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
