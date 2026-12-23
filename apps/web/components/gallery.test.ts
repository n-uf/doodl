// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import GalleryPage from "@/app/gallery/page";
import { DRAWINGS_KEY, OLD_DRAWINGS_KEY } from "@/lib/drawings";
import { StudioProvider } from "./providers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {} }) }));
vi.mock("next/link", () => ({ default: (props: object) => h("a", props) }));

const drawing = { id: "a", name: "Mine", version: 2, document: { kind: "web" }, shapes: [], createdAt: 1, updatedAt: 1 };
const INVITE = "CREATE YOUR FIRST DRAWING";
let root: Root;

async function show(): Promise<string> {
  const box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => root.render(h(StudioProvider, null, h(GalleryPage))));
  return box.textContent;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("invites to a first drawing only when there is none", async () => {
  expect(await show()).toContain(INVITE);
});

it("says that drawings can't be read, beside those that can", async () => {
  localStorage.setItem(OLD_DRAWINGS_KEY, "[{broken");
  const alone = await show();
  expect(alone).toContain("CAN’T BE READ");
  expect(alone).not.toContain(INVITE);
  await act(async () => root.unmount());
  localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [drawing] }));
  const both = await show();
  expect(both).toContain("CAN’T BE READ");
  expect(both).toContain("Mine");
});

it("shows no date for a record that has none", async () => {
  localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [{ id: "a", name: "Broken" }, { ...drawing, updatedAt: 1e12 }] }));
  const text = await show();
  expect(text).toContain("Can’t be readOPEN");
  expect(text).toMatch(/0 shapes • [A-Z][a-z]{2} \d{1,2}, 2001/); // which day depends on the time zone
});

it("says that the browser blocks them", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("no", "SecurityError");
  });
  const text = await show();
  expect(text).toContain("DOES NOT LET THE SITE READ");
  expect(text).not.toContain(INVITE);
});

it("says why a drawing was not deleted", async () => {
  localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ drawings: [drawing] }));
  await show();
  const alert = vi.fn();
  vi.stubGlobal("alert", alert);
  vi.stubGlobal("confirm", () => true);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("no", "QuotaExceededError");
  });
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent === "DELETE")!;
  await act(async () => button.click());
  expect(alert).toHaveBeenCalledWith("Not deleted: no room left in this browser");
});
