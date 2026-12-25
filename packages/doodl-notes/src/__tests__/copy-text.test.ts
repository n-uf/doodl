/**
 * `copyText`: when the clipboard is asked, with what, and what is tried when it refuses. The clipboard, the page and the
 * old way of copying are stand-ins: a real one is in the end-to-end tests.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "../export";

type Way = "write" | "writeText" | "execCommand";

afterEach(() => void vi.unstubAllGlobals());

/** A browser that says this of each way to copy ("missing": it does not have it), and what each was given, in order. */
function browser(says: Partial<Record<Way, "yes" | "no" | "missing">> & { item?: "missing" | "no promises" }) {
  const asked: Array<[Way, string]> = [];
  const refused = () => new DOMException("refused", "NotAllowedError");
  let field = "";
  class ClipboardItem {
    constructor(readonly parts: Record<string, Promise<Blob>>) {
      if (says.item === "no promises") throw new TypeError("not a Blob");
    }
  }
  const clipboard = {
    ...(says.write === "missing"
      ? {}
      : {
          write: vi.fn(async ([item]: ClipboardItem[]) => {
            if (says.write === "no") throw refused();
            // (As a browser does it: nothing is written until the text is there.)
            asked.push(["write", await (await item!.parts["text/plain"]!).text()]);
          }),
        }),
    ...(says.writeText === "missing"
      ? {}
      : {
          writeText: vi.fn(async (text: string) => {
            if (says.writeText === "no") throw refused();
            asked.push(["writeText", text]);
          }),
        }),
  };
  const insecure = says.write === "missing" && says.writeText === "missing";
  vi.stubGlobal("window", { navigator: insecure ? {} : { clipboard }, ...(says.item === "missing" ? {} : { ClipboardItem }) });
  vi.stubGlobal("document", {
    createElement: () => ({ append() {}, setAttribute() {}, style: {}, remove() {}, select(this: { value: string }) { field = this.value; } }),
    execCommand: () => {
      if (says.execCommand !== "yes") return false;
      asked.push(["execCommand", field]);
      return true;
    },
  });
  const copy = (text: string | Promise<string>) => copyText({ append() {} } as unknown as ShadowRoot, text);
  return { copy, asked, clipboard };
}

/** A text that is made when `ready` is called. */
function later() {
  let ready!: (text: string) => void;
  let fail!: (error: Error) => void;
  const text = new Promise<string>((resolve, reject) => ([ready, fail] = [resolve, reject]));
  return { text, ready, fail };
}

describe("copying a text that is still being made", () => {
  it("asks the clipboard at once, before the text is there and before anything is awaited", async () => {
    const { copy, asked, clipboard } = browser({});
    const { text, ready } = later();
    const copied = copy(text);
    // (Still in the same turn as the call, which is a click's.)
    expect(clipboard.write).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([]);
    ready("the link");
    expect(await copied).toBe(true);
    expect(asked).toEqual([["write", "the link"]]);
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it.each([
    ["there is no ClipboardItem", { item: "missing" }],
    ["ClipboardItem takes no promise", { item: "no promises" }],
    ["the clipboard has no write", { write: "missing" }],
    ["the write is refused", { write: "no" }],
  ] as const)("copies the text when it is there, where %s", async (_, says) => {
    const { copy, asked } = browser(says);
    const { text, ready } = later();
    const copied = copy(text);
    ready("the link");
    expect(await copied).toBe(true);
    expect(asked).toEqual([["writeText", "the link"]]);
  });

  it("copies the old way on a page that is not secure, and where the page's policy blocks the clipboard", async () => {
    for (const says of [
      { write: "missing", writeText: "missing", item: "missing", execCommand: "yes" },
      { write: "no", writeText: "no", execCommand: "yes" },
    ] as const) {
      const { copy, asked } = browser(says);
      expect(await copy(Promise.resolve("the link"))).toBe(true);
      expect(asked).toEqual([["execCommand", "the link"]]);
    }
  });

  it("says that nothing was copied when every way is refused", async () => {
    const { copy, asked } = browser({ write: "no", writeText: "no", execCommand: "no" });
    expect(await copy(Promise.resolve("the link"))).toBe(false);
    expect(asked).toEqual([]);
  });

  it.each([{}, { item: "missing" }, { item: "no promises" }, { write: "no" }] as const)("copies nothing when there is no text after all (%o), and leaves no error behind", async (says) => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const { copy, asked, clipboard } = browser({ ...says, execCommand: "yes" });
      const { text, fail } = later();
      const copied = copy(text);
      fail(new Error("too long"));
      expect(await copied).toBe(false);
      expect(asked).toEqual([]);
      expect(clipboard.writeText).not.toHaveBeenCalled();
      await new Promise((done) => setTimeout(done, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

describe("copying a text that is ready", () => {
  it("writes it as text, at once", async () => {
    const { copy, asked, clipboard } = browser({});
    const copied = copy("the brief");
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(await copied).toBe(true);
    expect(asked).toEqual([["writeText", "the brief"]]);
  });
});
