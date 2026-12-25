/**
 * The package can be imported where there is no page (a server that renders an app, a build): its parts use the global
 * `document` and `window`, but only once the overlay is mounted. This file runs in plain Node.
 */
import { expect, it } from "vitest";

it("can be imported with no document and no window, and unmounting there does nothing", async () => {
  expect([typeof window, typeof document]).toEqual(["undefined", "undefined"]);
  const notes = await import("../index");
  expect(notes.mount).toBeTypeOf("function");
  expect(() => notes.unmount()).not.toThrow();
  await import("../react");
  expect((await import("../lazy")).mountLazy).toBeTypeOf("function");
  await import("../doodl-notes-loader");
});
