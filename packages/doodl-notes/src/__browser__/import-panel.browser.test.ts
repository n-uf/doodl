/**
 * The import panel in real Chromium: a file that is read slowly is ignored when the panel was closed meanwhile.
 */

import { afterEach, describe, expect, it } from "vitest";
import { mergeNotes, openImportPanel } from "../import";
import { createNotesDocument } from "../notes";

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

/** Open a panel, choose a file whose text arrives after `delay` ms, and return what the panel did with it. */
async function choose(delay: number, closeBefore: boolean): Promise<{ texts: string[]; messages: string[] }> {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = host.attachShadow({ mode: "open" });
  const texts: string[] = [];
  const panel = openImportPanel({
    doc: document,
    root,
    onText(text) {
      texts.push(text);
      return { ok: false, message: "kept open" };
    },
    onClose() {},
  });
  const input = root.querySelector("input[type=file]") as HTMLInputElement;
  const transfer = new DataTransfer();
  transfer.items.add(new File(["{}"], "notes.json", { type: "application/json" }));
  input.files = transfer.files;

  const native = File.prototype.text;
  File.prototype.text = () => new Promise((resolve) => setTimeout(() => resolve("{}"), delay));
  try {
    input.dispatchEvent(new Event("change"));
    if (closeBefore) panel.destroy();
    await new Promise((resolve) => setTimeout(resolve, delay + 50));
  } finally {
    File.prototype.text = native;
  }
  const messages = Array.from(root.querySelectorAll(".status")).map((node) => node.textContent ?? "");
  return { texts, messages };
}

/** Choose a file of `megabytes` MB (a Blob of one repeated chunk: no real memory) into a panel wired to `mergeNotes`. */
async function chooseBig(megabytes: number): Promise<{ message: string; longestGap: number }> {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = host.attachShadow({ mode: "open" });
  const current = createNotesDocument({ url: "https://example.com/" });
  openImportPanel({
    doc: document,
    root,
    onText(text) {
      const result = mergeNotes(current, text);
      return { ok: result.ok, message: result.message };
    },
    onClose() {},
  });
  const chunk = new Blob(["x".repeat(1_000_000)]);
  const big = new File(Array.from({ length: megabytes }, () => chunk), "big.json", { type: "application/json" });
  expect(big.size).toBe(megabytes * 1_000_000);
  const transfer = new DataTransfer();
  transfer.items.add(big);
  const input = root.querySelector("input[type=file]") as HTMLInputElement;
  input.files = transfer.files;

  // The longest time the page went without running a 10 ms timer while the file was read.
  let longestGap = 0;
  let last = performance.now();
  const ticker = setInterval(() => {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    last = now;
  }, 10);
  input.dispatchEvent(new Event("change"));
  const status = root.querySelector(".status") as HTMLElement;
  const started = performance.now();
  while (!status.textContent && performance.now() - started < 10_000) await new Promise((resolve) => setTimeout(resolve, 20));
  clearInterval(ticker);
  return { message: status.textContent ?? "", longestGap };
}

describe("the import panel", () => {
  it("reads at most 6 MB of a huge file, refuses it as over 2 MB, and does not freeze the page", async () => {
    // 600 MB: read in full it would take the tab's memory and a long frame; the cap reads 6 MB of it.
    const { message, longestGap } = await chooseBig(600);
    expect(message).toBe("Could not import: the text is over 2 MB.");
    expect(longestGap).toBeLessThan(250);
  });

  it("hands the text of a chosen file to the importer", async () => {
    const { texts, messages } = await choose(20, false);
    expect(texts).toEqual(["{}"]);
    expect(messages).toEqual(["kept open"]);
  });

  it("ignores a slow file read that finishes after the panel was closed", async () => {
    const { texts } = await choose(60, true);
    expect(texts).toEqual([]);
  });
});
