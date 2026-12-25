// @vitest-environment jsdom
// Escape in the page around the phone, which hears it as long as the focus has not gone into the frame.
import { answerFor } from "phone-pocket";
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePhoneView, type PhoneView } from "./use-phone-view";

let root: Root;
let phone: PhoneView;
/** The finger is down in the phone, as the stage says on its frame. */
let down = false;
/** What listens further on: the panels, and the drawing surfaces of the document under the phone view. */
const others = vi.fn();

function Page({ panel }: { panel: boolean }) {
  const small = useRef<HTMLAnchorElement>(null);
  phone = usePhoneView(small);
  return h("section", { id: "studio" }, h("a", { ref: small, href: "/phone" }), h("iframe", { className: "pp-frame" }), panel && h("div", { className: "panel on" }));
}
const show = (panel = false) => act(async () => root.render(h(Page, { panel })));
const escape = (init: KeyboardEventInit = {}) =>
  act(async () => void document.querySelector("a")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init })));

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: true, addEventListener() {}, removeEventListener() {} }));
  history.replaceState(null, "", "/phone");
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await show();
  answerFor(document.querySelector(".pp-frame")!, () => down);
  window.addEventListener("keydown", others);
});
afterEach(async () => {
  await act(async () => root.unmount());
  window.removeEventListener("keydown", others);
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  down = false;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("Escape puts the phone away, and nothing else hears it", async () => {
  expect(phone.on).toBe(true);
  await escape();
  expect([phone.on, others.mock.calls.length]).toEqual([false, 0]);
});

it("Escape while the finger is down leaves the phone out, also held down; the finger hears it, the panels don't", async () => {
  const finger = vi.fn();
  window.addEventListener("keydown", finger, true); // it listens on this window from the press on
  down = true;
  await escape();
  await escape({ repeat: true });
  window.removeEventListener("keydown", finger, true);
  expect([phone.on, finger.mock.calls.length, others.mock.calls.length]).toEqual([true, 2, 0]);
  down = false;
  await escape();
  expect(phone.on).toBe(false);
});

it("Escape is for what is open above the studio, but not while the finger is down", async () => {
  await show(true);
  down = true;
  await escape();
  expect(others).not.toHaveBeenCalled();
  down = false;
  await escape();
  expect([phone.on, others.mock.calls.length]).toEqual([true, 1]);
});
