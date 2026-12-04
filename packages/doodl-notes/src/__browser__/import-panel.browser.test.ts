/**
 * The import panel in real Chromium: a file that is read slowly is ignored when the panel was closed meanwhile.
 */

import { afterEach, describe, expect, it } from "vitest";
import { openImportPanel } from "../import";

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

describe("the import panel", () => {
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
