/**
 * Share links, in real Chromium with real input: "Copy link", a page opened with `#doodl=`, the read-only view and
 * "Import to edit", bad and oversized fragments, that the fragment never reaches the server, and a hash-routed app.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseNotes, serializeNotes } from "../format";
import { compactForLink, encodeLink } from "../share";
import { pageWith } from "../__tests__/fixtures/link-notes";

interface Tryout {
  url: string;
  requests: Array<{ url: string; referer: string }>;
  close(): Promise<void>;
}

interface LinkHandle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  getLink(): Promise<string | undefined>;
  copyLink(): Promise<boolean>;
  unmount(): void;
  importNotes(text: string): { ok: boolean; added: number; message: string };
  startHighlighting(): void;
}
declare global {
  interface Window {
    __routed?: string;
  }
}
const handle = (page: Page) => page.evaluateHandle(() => (window as unknown as { overlay: LinkHandle }).overlay);

let tryout: Tryout;
let browser: Browser;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

const WORDING =
  "Anyone who opens this link sees your notes, on a page where doodl-notes is installed. Nothing is uploaded. The link can end up in chat logs and browser history, and scripts on the page may record the address.";

describe("share links", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  /** A fresh context (its own storage, as another person's browser), with the page opened at `path`. */
  async function open(path = "", init?: () => void) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
    contexts.push(context);
    const page = await context.newPage();
    if (init) await page.addInitScript(init);
    const errors: string[] = [];
    // Every console message of every type, to check that none of them holds a link's payload.
    const messages: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(String(error));
      messages.push(String(error));
    });
    page.on("console", (message) => {
      messages.push(message.text());
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(tryout.url + path.replace(/^\//, ""));
    await page.waitForFunction(() => (window as unknown as { doodlNotes?: unknown }).doodlNotes !== undefined || document.readyState === "complete");
    await page.evaluate(() => {
      (window as unknown as { overlay: unknown }).overlay = (window as unknown as { doodlNotes: unknown }).doodlNotes;
    });
    return { page, errors, messages };
  }

  /** The page logged nothing that holds the link's payload (or the start of it). */
  const logsNoPayload = (messages: string[], link: string) => {
    const payload = link.slice(link.indexOf("#doodl=") + 7);
    expect(payload.length).toBeGreaterThan(100);
    for (const message of messages) {
      expect(message).not.toContain(payload.slice(0, 40));
      expect(message).not.toContain("#doodl=");
    }
  };

  const notes = (page: Page) => page.evaluate(() => (window as unknown as { overlay: LinkHandle }).overlay.getDocument().notes);
  const toast = (page: Page) => page.locator(".toast");
  const bar = (page: Page) => page.locator(".bar");
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');

  async function circle(page: Page, target: Locator, pad = 14): Promise<void> {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const rx = box.width / 2 + pad;
    const ry = box.height / 2 + pad;
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
    await page.mouse.up();
    await page.waitForTimeout(40);
  }

  async function saveNote(page: Page, comment: string): Promise<void> {
    await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    // The session goes on after a note (back to drawing): Esc ends it.
    await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "drawing");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "idle");
  }

  /** "Copy share link": it is in the dock's menu, behind the arrow. */
  async function copyLink(page: Page): Promise<void> {
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .copy-link").click();
  }

  async function startDrawing(page: Page, tool?: "ellipse" | "rect"): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state !== "idle");
    // The tool chosen for one note stays chosen for the next (also Highlight): say which ("freehand" is the pen).
    await page.locator(`[data-tool="${tool ?? "freehand"}"]`).click();
    await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "drawing");
  }

  /** One real note on the pricing button, and the link to it, copied with the "Copy link" button. */
  async function makeLink(path = "?plan=pro#pricing") {
    const made = await open(path);
    await startDrawing(made.page);
    await circle(made.page, cta(made.page));
    await saveNote(made.page, "Make this button stand out");
    await copyLink(made.page);
    await toast(made.page).filter({ hasText: "Copied the link" }).waitFor();
    const link = await made.page.evaluate(() => navigator.clipboard.readText());
    return { ...made, link };
  }

  it('"Copy link" copies the page\'s own address plus #doodl= and the notes, and says what a link means', async () => {
    const { page, link, errors, messages } = await makeLink();
    logsNoPayload(messages, link);
    expect(link.startsWith(`${tryout.url}?plan=pro#pricing#doodl=`)).toBe(true);
    expect(link.length).toBeLessThanOrEqual(8000);
    expect(await toast(page).textContent()).toContain(WORDING);
    // Under the near mark: nothing said about the size. The tooltip names the limit, and keeps the privacy words.
    expect(await toast(page).textContent()).toMatch(/^Copied the link\. Anyone/);
    await page.locator(".dock .handoff").click();
    const title = (await page.locator(".menu .copy-link").getAttribute("title"))!;
    await page.keyboard.press("Escape");
    expect(title).toContain("links are limited to 8,000 so chat and email apps don't cut them");
    expect(title.endsWith(WORDING)).toBe(true);
    // The payload is the notes JSON, as v1 (the `/` between its runs of characters says nothing, and goes first).
    const payload = link.slice(link.indexOf("#doodl=") + 7);
    const read = parseNotes(
      await page.evaluate(async (p) => {
        const bytes = Uint8Array.from(atob(p.replaceAll("/", "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      }, payload),
    );
    expect(read.notes).toHaveLength(1);
    expect(read.notes[0]!.comment).toBe("Make this button stand out");
    expect(read.notes[0]!.status).toBe("exact");
    // `getLink` makes the same link (the export time inside it moves on, so only the address part is the same).
    expect(await (await handle(page)).evaluate((h) => h.getLink())).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?plan=pro#pricing#doodl=[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/);
    expect(errors).toEqual([]);
  });

  it("opens a link: the notes show read-only, the fragment is gone, the rest of the address stays, and nothing is saved", async () => {
    const { link } = await makeLink();
    const fresh = await open(link.slice(tryout.url.length));
    const { page, errors, messages } = fresh;
    await bar(page).waitFor();
    expect(await bar(page).textContent()).toContain("Shared notes (1), read-only.");
    await page.locator(".note canvas").first().waitFor({ state: "attached" });
    expect(await page.locator(".note").count()).toBe(1);
    expect(await page.locator(".note .badge").first().getAttribute("title")).toBe("Make this button stand out");
    // The address: only our fragment is gone.
    expect(await page.evaluate(() => location.href)).toBe(`${tryout.url}?plan=pro#pricing`);
    // Read-only: not in the notes, not saved, not exported.
    expect(await notes(page)).toHaveLength(0);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("doodl-notes:notes:")))).toEqual([]);
    expect(await page.locator(".dock .copy").getAttribute("aria-label")).toBe("Copy for agent: no notes of your own yet");
    expect(await page.locator(".dock .share").getAttribute("aria-disabled")).toBe("true");
    expect(await page.locator(".dock .notes-list").getAttribute("aria-label")).toBe("1 note");

    // "Import to edit" goes through the import path: now they are this page's own notes, saved.
    await bar(page).locator(".import-shared").click();
    expect(await bar(page).isHidden()).toBe(true);
    expect(await toast(page).textContent()).toBe("Imported 1 note.");
    expect(await notes(page)).toHaveLength(1);
    expect(await page.locator(".note").count()).toBe(1);
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { doodlNotes?: unknown }).doodlNotes !== undefined);
    await page.locator(".note").waitFor({ state: "attached" });
    expect(await bar(page).isHidden()).toBe(true);
    expect(await page.locator(".note").count()).toBe(1);
    expect(errors).toEqual([]);
    // Neither the page that made the link nor the one that opened it logged the payload.
    logsNoPayload(messages, link);
  });

  it("lists shared notes with no delete button, and 'Delete all' is greyed until they are imported", async () => {
    const { link } = await makeLink();
    const { page, errors } = await open(link.slice(tryout.url.length));
    await bar(page).waitFor();
    await page.locator(".dock .notes-list").click();
    await page.locator(".list").waitFor();
    expect(await page.locator(".list .pick").count()).toBe(1);
    expect(await page.locator(".list .pick .muted").textContent()).toBe("shared, read-only");
    expect(await page.locator(".list .trash").count()).toBe(0);
    expect(await page.locator(".list .delete-all").isDisabled()).toBe(true);
    // Imported, they are the page's own: now they can be deleted.
    await bar(page).locator(".import-shared").click();
    await page.locator(".list .trash").waitFor();
    expect(await page.locator(".list .trash").getAttribute("aria-label")).toBe("Delete note 1");
    expect(await page.locator(".list .delete-all").isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  });

  it('"Close" drops the read-only notes without importing them', async () => {
    const { link } = await makeLink();
    const { page } = await open(link.slice(tryout.url.length));
    await bar(page).waitFor();
    await bar(page).locator(".close-shared").click();
    expect(await bar(page).isHidden()).toBe(true);
    expect(await page.locator(".note").count()).toBe(0);
    expect(await notes(page)).toHaveLength(0);
  });

  // What this proves: the server's log of every request URL and Referer, over the page loads of this file (copying a
  // link, opening it, reloading it), holds no fragment. Browsers do not send a fragment in either, so this is a check
  // that the overlay and the fixture never put it in a request of their own (a fetch, a beacon, a link); it is not a
  // test of the browser.
  it("the requests and Referers of the page loads carry no fragment", async () => {
    const { link } = await makeLink();
    const { page, messages } = await open(link.slice(tryout.url.length));
    await bar(page).waitFor();
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { doodlNotes?: unknown }).doodlNotes !== undefined);
    logsNoPayload(messages, link);
    expect(tryout.requests.length).toBeGreaterThan(5);
    const payload = link.slice(link.indexOf("#doodl=") + 7);
    for (const request of tryout.requests) {
      expect(request.url).not.toContain("doodl=");
      expect(request.url).not.toContain(payload.slice(0, 40));
      expect(request.referer).not.toContain("doodl=");
      expect(request.referer).not.toContain(payload.slice(0, 40));
    }
  });

  it("fails quietly on a bad or oversized fragment: one status line, the fragment gone, nothing thrown", async () => {
    const bad = [
      "!!!not-base64!!!",
      "SGVsbG8gd29ybGQ", // base64 of text that is not deflate data
      "", // nothing
      "A".repeat(9000), // oversized
    ];
    for (const payload of bad) {
      const { page, errors } = await open(`?keep=1#pricing#doodl=${payload}`);
      await toast(page).waitFor();
      expect(await toast(page).textContent(), payload.slice(0, 12)).toBe("The notes in this link could not be read.");
      expect(await toast(page).count()).toBe(1);
      expect(await page.evaluate(() => location.href)).toBe(`${tryout.url}?keep=1#pricing`);
      expect(await bar(page).isHidden()).toBe(true);
      expect(await notes(page)).toHaveLength(0);
      expect(errors, payload.slice(0, 12)).toEqual([]);
    }
  });

  it("refuses politely a link over 8,000 characters and points to the file", async () => {
    const { page, errors } = await open("");
    const many = serializeNotes(pageWith(80), 0);
    const result = await page.evaluate((text) => (window as unknown as { overlay: LinkHandle }).overlay.importNotes(text), many);
    expect(result).toMatchObject({ ok: true, added: 80 });
    expect(await (await handle(page)).evaluate((h) => h.getLink())).toBeUndefined();
    await page.evaluate(() => navigator.clipboard.writeText("nothing copied"));
    await copyLink(page);
    await toast(page).filter({ hasText: "would be" }).waitFor();
    const said = (await toast(page).textContent())!;
    expect(said).toMatch(
      /^This link would be [\d,]+ characters; links are limited to 8,000 so chat and email apps don't cut them\.Download notes$/,
    );
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("nothing copied");
    // The message carries the way out, for a longer window than a plain one (it goes by itself: see toast.e2e.test.ts).
    expect(await toast(page).isVisible()).toBe(true);
    const download = page.waitForEvent("download");
    await toast(page).locator(".act").click();
    expect((await download).suggestedFilename()).toMatch(/\.doodl-notes\.json$/);
    expect(await toast(page).isHidden()).toBe(true);
    expect(errors).toEqual([]);
  });

  describe("where the clipboard is open only within a click, as in Safari", () => {
    /** What the page of these tests has on its window. */
    interface Play {
      /** Every time the clipboard was asked, and whether that was within the click. */
      asked: string[];
      /** Press the share button this many times, one right after the other. */
      press(times: number): void;
      /** The next write is left open, and put in `held`: the browser says nothing until it is finished or refused. `made`: how many links they waited for are there. */
      hold: boolean;
      held: Array<{ finish(): void; refuse(): void }>;
      made: number;
    }
    type P = Window & { play: Play; overlay: LinkHandle };

    /** A page with a note, no message on it and "nothing copied" on the clipboard, which plays Safari's rule from here on. */
    async function safari() {
      const { page, errors } = await makeLink();
      // (The message of the copy that made the link is still there: what is waited for below is a new one.)
      await toast(page).locator(".x").click();
      await toast(page).waitFor({ state: "hidden" });
      await page.evaluate(async () => {
        const { clipboard } = navigator;
        await clipboard.writeText("nothing copied");
        const [write, writeText] = [clipboard.write.bind(clipboard), clipboard.writeText.bind(clipboard)];
        // (Only while the press itself runs: anything after the first `await` is too late.)
        let inClick = false;
        const play: Play = {
          asked: [],
          press(times) {
            const share = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock .share")!;
            inClick = true;
            for (let i = 0; i < times; i++) share.click();
            inClick = false;
          },
          hold: false,
          held: [],
          made: 0,
        };
        (window as unknown as P).play = play;
        const only = <A extends unknown[]>(name: string, real: (...args: A) => Promise<void>) => (...args: A) => {
          play.asked.push(`${name} ${inClick ? "in the click" : "too late"}`);
          return inClick ? real(...args) : Promise.reject(new DOMException("not in a click", "NotAllowedError"));
        };
        clipboard.write = only("write", (items: ClipboardItem[]) => {
          if (!play.hold) return write(items);
          play.hold = false;
          void items[0]!.getType("text/plain").then(() => play.made++);
          return new Promise<void>((resolve, reject) => {
            play.held.push({ finish: () => resolve(write(items)), refuse: () => reject(new DOMException("another write", "NotAllowedError")) });
          });
        });
        clipboard.writeText = only("writeText", writeText);
        document.execCommand = () => false;
      });
      return { page, errors };
    }
    const asked = (page: Page) => page.evaluate(() => (window as unknown as P).play.asked);
    const press = (page: Page, times = 1) => page.evaluate((n) => (window as unknown as P).play.press(n), times);
    const pasted = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
    /** Press once, with the write left open, and wait until its link is made. */
    async function pressAndHold(page: Page) {
      const made = await page.evaluate(() => {
        const { play } = window as unknown as P;
        play.hold = true;
        play.press(1);
        return play.made;
      });
      await page.waitForFunction((before) => (window as unknown as P).play.made > before, made);
    }
    /** The browser's answer to a write that was left open. */
    const answer = (page: Page, which: number, says: "finish" | "refuse") => page.evaluate(([at, how]) => (window as unknown as P).play.held[at]![how](), [which, says] as const);

    it("asks the clipboard within the click, and once for two quick clicks", async () => {
      const { page, errors } = await safari();
      await press(page, 2);
      await toast(page).filter({ hasText: "Copied the link" }).waitFor();
      expect(await asked(page)).toEqual(["write in the click"]);
      expect(await pasted(page)).toContain("#doodl=");
      // And again, once the first copy is done.
      await press(page);
      expect(await asked(page)).toEqual(["write in the click", "write in the click"]);
      expect(errors).toEqual([]);
    });

    it("copies on the next click when the browser never answers the first, and the first says nothing when it is cancelled later", async () => {
      const { page, errors } = await safari();
      await pressAndHold(page);
      expect(await toast(page).isHidden()).toBe(true);
      expect(await pasted(page)).toBe("nothing copied");

      await press(page);
      await toast(page).filter({ hasText: "Copied the link" }).waitFor();
      expect(await pasted(page)).toContain("#doodl=");
      // Now the first is refused, and so is what it tries then.
      await answer(page, 0, "refuse");
      await expect.poll(() => asked(page)).toEqual(["write in the click", "write in the click", "writeText too late"]);
      await page.waitForTimeout(100);
      expect(await toast(page).textContent()).toMatch(/^Copied the link\./);
      expect(errors).toEqual([]);
    });

    it("does not say that it failed when a second write is refused because the first has just copied the link", async () => {
      const { page } = await safari();
      await pressAndHold(page);
      await pressAndHold(page);
      await answer(page, 0, "finish");
      await toast(page).filter({ hasText: "Copied the link" }).waitFor();
      await answer(page, 1, "refuse");
      await expect.poll(async () => (await asked(page)).length).toBe(3);
      await page.waitForTimeout(100);
      expect(await toast(page).textContent()).toMatch(/^Copied the link\./);
      expect(await pasted(page)).toContain("#doodl=");
      // A later one that is refused says so again.
      await pressAndHold(page);
      await answer(page, 2, "refuse");
      await toast(page).filter({ hasText: "Could not copy to the clipboard." }).waitFor();
    });

    it("says that it could not copy when the only copy is refused", async () => {
      const { page } = await safari();
      await pressAndHold(page);
      await answer(page, 0, "refuse");
      await toast(page).filter({ hasText: "Could not copy to the clipboard." }).waitFor();
      expect(await pasted(page)).toBe("nothing copied");
    });

    it("answers false once the overlay is unmounted, with a copy still open", async () => {
      const { page, errors } = await safari();
      const answers = await page.evaluate(async () => {
        const { play, overlay } = window as unknown as P;
        play.hold = true;
        play.press(1);
        // (While the link is being made, and when it is there and the browser has not answered.)
        overlay.unmount();
        const early = await overlay.copyLink();
        while (!play.made) await new Promise((done) => setTimeout(done, 5));
        return [early, await overlay.copyLink()];
      });
      expect(answers).toEqual([false, false]);
      expect(await asked(page)).toEqual(["write in the click"]);
      expect(errors).toEqual([]);
    });
  });

  it("copies a link that is near the limit, and says how near", async () => {
    const { page, errors } = await open("");
    // The fewest notes of the fixture whose link is over 6,000 characters (the address and the status add a little).
    let count = 20;
    while ((await encodeLink(serializeNotes(compactForLink(pageWith(count)), 0))).length < 6300) count++;
    const result = await page.evaluate((text) => (window as unknown as { overlay: LinkHandle }).overlay.importNotes(text), serializeNotes(pageWith(count), 0));
    expect(result).toMatchObject({ ok: true, added: count });
    await copyLink(page);
    await toast(page).filter({ hasText: "Copied the link" }).waitFor();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link.length).toBeGreaterThan(6000);
    expect(link.length).toBeLessThanOrEqual(8000);
    const said = (await toast(page).textContent())!;
    expect(said).toContain(`It's ${link.length.toLocaleString("en-US")} of the 8,000 characters a link may have; some chat and email apps cut long links.`);
    expect(said).toContain(WORDING);
    expect(await toast(page).locator(".act").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("a 20-note page of real notes (pens, ovals, boxes, highlights) fits in a link", async () => {
    const { page, errors } = await open("");
    await page.setViewportSize({ width: 1440, height: 1100 });
    const paragraphs = page.locator("article").first().locator("p");
    for (let i = 0; i < 20; i++) {
      const kind = i % 4;
      if (kind === 3) {
        const index = 1 + Math.floor(i / 4);
        await paragraphs.nth(index).scrollIntoViewIfNeeded();
        await page.evaluate(() => (window as unknown as { overlay: LinkHandle }).overlay.startHighlighting());
        const where = await paragraphs.nth(index).evaluate((p) => {
          const range = document.createRange();
          const node = p.firstChild!;
          range.setStart(node, 0);
          range.setEnd(node, 44);
          const rects = range.getClientRects();
          const first = rects[0]!;
          const last = rects[rects.length - 1]!;
          return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
        });
        await page.mouse.move(where.x1, where.y1);
        await page.mouse.down();
        await page.mouse.move(where.x2, where.y2, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "commenting");
        await page.locator(".comment textarea").fill(`Note ${i + 1}: say this in fewer words, and link the source`);
        await page.keyboard.press("Control+Enter");
        // The session goes on (back to the Highlight tool): Esc ends it.
        await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "highlighting");
        await page.keyboard.press("Escape");
      } else if (kind === 0) {
        await startDrawing(page);
        await circle(page, page.locator("button.cta").nth(i % 3));
        await saveNote(page, `Note ${i + 1}: make this button stand out more, and say what the trial includes`);
      } else {
        const target = kind === 1 ? page.locator(".plan").nth(i % 3) : paragraphs.nth(2 + Math.floor(i / 4));
        await target.scrollIntoViewIfNeeded();
        const box = (await target.boundingBox())!;
        await startDrawing(page, kind === 1 ? "ellipse" : "rect");
        // (A number is pressed before the page is drawn on: a block marked a second time starts its mark further out, clear of the first one's number.)
        const pad = 6 + 20 * Math.floor(i / 12);
        await page.mouse.move(box.x - pad, box.y - pad);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
        await page.mouse.move(box.x + box.width + pad, box.y + box.height + pad, { steps: 5 });
        await page.mouse.up();
        await page.waitForTimeout(40);
        await saveNote(page, `Note ${i + 1}: this block needs another look, the copy is long and the spacing is tight`);
      }
      await page.waitForFunction(() => (window as unknown as { overlay: LinkHandle }).overlay.state === "idle");
    }
    const made = await notes(page);
    expect(made).toHaveLength(20);
    expect(new Set(made.map((note) => note.kind))).toEqual(new Set(["drawing", "highlight"]));
    const link = (await (await handle(page)).evaluate((h) => h.getLink()))!;
    const raw = JSON.stringify(await page.evaluate(() => (window as unknown as { overlay: LinkHandle }).overlay.getDocument())).length;
    console.info(`20 real notes: ${raw} chars of JSON, ${link.length} chars in the link (limit 8000)`);
    expect(link).toBeTruthy();
    expect(link.length).toBeLessThanOrEqual(8000);
    // And it reads back on another browser as 20 read-only notes.
    const other = await open(link.slice(tryout.url.length));
    await bar(other.page).waitFor();
    expect(await bar(other.page).textContent()).toContain("Shared notes (20), read-only.");
    expect(errors).toEqual([]);
  }, 120_000);

  /** `count` small notes (no marks) in the v1 format, as a file's text, with ids that start with `prefix`. */
  function plainNotes(count: number, prefix: string): string {
    const [first] = pageWith(1).notes;
    const many = Array.from({ length: count }, (_, i) => ({ ...first!, id: `${prefix}${i}`, shapes: [], status: undefined }));
    return serializeNotes({ ...pageWith(1), notes: many }, 0);
  }

  describe("the shared view", () => {
    it("takes the same limit as an import: it is not shown when the page would hold over 1,000 notes, and Import keeps the bar when it is refused", async () => {
      const { link } = await makeLink();
      const payload = link.slice(link.indexOf("#doodl=") + 7);
      // A page with 999 notes of its own (restored from storage when the link is opened): one more is room for the link's one.
      const { page, errors } = await open("");
      const bulk = plainNotes(999, "mine-");
      expect(await page.evaluate((text) => (window as unknown as { overlay: LinkHandle }).overlay.importNotes(text), bulk)).toMatchObject({ ok: true, added: 999 });
      await page.waitForTimeout(900);
      // (A new load: going to the same address with only a new fragment would not reload the page.)
      await page.goto("about:blank");
      await page.goto(`${tryout.url}#doodl=${payload}`);
      await bar(page).waitFor();
      expect(await bar(page).textContent()).toContain("Shared notes (1), read-only.");
      // One more of its own makes the shared note one too many: the merge is refused, and the notes stay in the view.
      await page.evaluate((text) => (window as unknown as { overlay: LinkHandle }).overlay.importNotes(text), plainNotes(1, "later-"));
      await bar(page).locator(".import-shared").click();
      expect(await toast(page).textContent()).toMatch(/^Could not import: the page would have 1001 notes/);
      expect(await bar(page).isHidden()).toBe(false);

      // And a page already at the limit does not show the link's notes at all (one status line, no bar).
      const full = await open("");
      await full.page.evaluate((text) => (window as unknown as { overlay: LinkHandle }).overlay.importNotes(text), plainNotes(1000, "full-"));
      await full.page.waitForTimeout(900);
      await full.page.goto("about:blank");
      await full.page.goto(`${tryout.url}#doodl=${payload}`);
      await toast(full.page).waitFor();
      expect(await toast(full.page).textContent()).toBe("The notes in this link could not be read.");
      expect(await bar(full.page).isHidden()).toBe(true);
      expect(errors).toEqual([]);
    }, 120_000);

    it("does not show the notes when the app changed route while the link was being decoded", async () => {
      const { link } = await makeLink();
      const payload = link.slice(link.indexOf("#doodl=") + 7);
      // Decoding takes 600 ms here, so the route can change meanwhile.
      const slow = () => {
        const text = Response.prototype.text;
        Response.prototype.text = async function (this: Response) {
          const result = await text.call(this);
          await new Promise((resolve) => setTimeout(resolve, 600));
          return result;
        };
      };
      const moved = await open(`spa/pricing#doodl=${payload}`, slow);
      await moved.page.evaluate(() => history.pushState({}, "", "/spa/about"));
      await moved.page.waitForTimeout(1200);
      expect(await bar(moved.page).isHidden()).toBe(true);
      expect(await moved.page.locator(".note").count()).toBe(0);
      expect(await toast(moved.page).isHidden()).toBe(true);

      // The same page, left where it was, shows them.
      const stayed = await open(`spa/pricing#doodl=${payload}`, slow);
      await bar(stayed.page).waitFor();
      expect(await bar(stayed.page).textContent()).toContain("Shared notes (1), read-only.");
    }, 60_000);
  });

  describe("a hash-routed app", () => {
    it("still routes right when doodl-notes.js comes first: the router sees #/pricing, and the notes show", async () => {
      const { link } = await makeLink();
      const payload = link.slice(link.indexOf("#doodl=") + 7);
      const { page, errors } = await open(`hash.html#/pricing#doodl=${payload}`);
      await bar(page).waitFor();
      expect(await page.evaluate(() => window.__routed)).toBe("/pricing");
      expect(await page.locator("h1").textContent()).toBe("Pricing");
      expect(await page.evaluate(() => location.hash)).toBe("#/pricing");
      expect(errors).toEqual([]);
    });

    it("mis-routes when the router script comes first: the limit docs/behaviour.md names", async () => {
      const { link } = await makeLink();
      const payload = link.slice(link.indexOf("#doodl=") + 7);
      const { page } = await open(`hash.html?routerfirst#/pricing#doodl=${payload}`);
      // The router ran before the overlay could take the fragment off: it read "/pricing#doodl=…" and found no route.
      expect(await page.evaluate(() => window.__routed)).toContain("#doodl=");
      expect(await page.locator("h1").textContent()).toBe("Not found");
    });

    it("routes as before without a fragment", async () => {
      const { page } = await open("hash.html#/about");
      expect(await page.evaluate(() => window.__routed)).toBe("/about");
    });
  });
});
