/** `<DoodlNotes lazy />`: the button only, until it is pressed; the whole bar without `lazy`; and nothing left when it goes. */
import { createElement } from "react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
// (Loaded before the component asks for them, so that a slow machine does not make the waits below too short.)
import "../lazy";
import "../overlay";
import { DoodlNotes } from "../react";
import type { DoodlNotesProps } from "../react";
import { openPage } from "./page";
import type { Page } from "./page";

/** (This package has no types of react-dom: only its tests use it.) */
interface Root {
  render(element: ReactElement): void;
  unmount(): void;
}

let page: Page;
let root: Root;
afterEach(async () => {
  root.unmount();
  // (React goes on for a moment, and asks for the window.)
  await page.settle();
  page.close();
});
const inside = <T extends HTMLElement>(selector: string): T | null | undefined => page.doc.querySelector("doodl-notes")?.shadowRoot?.querySelector<T>(selector);
async function render(props: DoodlNotesProps): Promise<void> {
  page = openPage('<div id="app"></div>');
  // (It looks for a window as it is imported.)
  // @ts-expect-error (as above)
  const { createRoot } = (await import("react-dom/client")) as { createRoot(element: Element): Root };
  root = createRoot(page.get("#app"));
  root.render(createElement(DoodlNotes, props));
}

it("puts the button on the page, and the notes when it is pressed", async () => {
  await render({ lazy: true, position: "bottom-left" });
  await vi.waitFor(() => expect(inside(".pill")).toBeTruthy());
  expect(inside(".corner")!.className).toContain("left");
  expect(inside(".dock")).toBeNull();
  inside(".pill")!.click();
  await vi.waitFor(() => expect(inside(".dock")).toBeTruthy());
  expect(page.doc.querySelectorAll("doodl-notes")).toHaveLength(1);
  root.unmount();
  await vi.waitFor(() => expect(page.doc.querySelector("doodl-notes")).toBeNull());
});

it("puts the whole bar there without `lazy`, as before", async () => {
  await render({});
  await vi.waitFor(() => expect(inside(".dock")).toBeTruthy());
  expect(inside(".pill")).toBeNull();
  root.unmount();
  await vi.waitFor(() => expect(page.doc.querySelector("doodl-notes")).toBeNull());
});
