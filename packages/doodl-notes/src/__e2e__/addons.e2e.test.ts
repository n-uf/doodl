/**
 * An add-on hears of everything a person does to a new note, in real Chromium with real input: that it was drawn, the
 * colour picked while its box is open, and what is typed in it. See `vitest.e2e.config.ts`.
 */
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";

let tryout: { url: string; close(): Promise<void> };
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

/** A page with an add-on on it, and a note just drawn around a button: its box is open. */
async function drawn() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(tryout.url);
  await page.waitForFunction(() => (window as any).overlay !== undefined);
  await page.evaluate(() => {
    const heard: Array<{ comment: string; color?: string }> = ((window as any).heard = []);
    (window as any).overlay.use({
      name: "far",
      setup(host: any) {
        (window as any).host = host;
        host.onNotes(({ put }: any) => heard.push(...put));
      },
    });
  });
  const last = () => page.evaluate(() => (window as any).heard.at(-1) as { comment: string; color?: string } | undefined);

  const target = page.locator('[data-testid="free-cta"]');
  await target.scrollIntoViewIfNeeded();
  await page.keyboard.press("Alt+Shift+D");
  await page.waitForFunction(() => (window as any).overlay.state === "drawing");
  await page.locator('.dock [data-tool="rect"]').click();
  const at = (await target.boundingBox())!;
  await page.mouse.move(at.x - 12, at.y - 12);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width + 12, at.y + at.height + 12, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => (window as any).overlay.state === "commenting");
  return { page, errors, last };
}

it("the box of a new note takes what someone else writes in it, and nothing is lost without a way back", async () => {
  const { page, errors } = await drawn();
  /** The note comes from elsewhere with this changed, as another browser sends it. */
  const sent = (change: { comment: string; color?: string }) =>
    page.evaluate((change) => (window as any).host.applyNotes({ put: [JSON.parse(JSON.stringify({ ...(window as any).host.getNotes()[0], ...change }))] }), change);
  const comment = () => page.evaluate(() => (window as any).host.getNotes()[0].comment as string);
  const field = page.locator(".comment textarea");
  const message = page.locator(".toast .msg");
  const write = async (text: string): Promise<void> => {
    await field.fill(text);
    await expect.poll(comment).toBe(text);
  };

  // The old text comes along with a colour: it is written over.
  await write("mine");
  await sent({ comment: "", color: "#0000aa" });
  expect(await field.inputValue()).toBe("mine");
  expect(await message.textContent()).toContain("Your text is kept");
  await expect.poll(comment).toBe("mine");
  // It comes alone: someone cleared the text.
  await sent({ comment: "" });
  expect(await field.inputValue()).toBe("");
  expect(await message.textContent()).toContain("after you did");
  await page.locator(".toast .act").click();
  expect([await field.inputValue(), await comment()]).toEqual(["mine", "mine"]);

  // Both write at once: the person's stays, and theirs can be taken.
  await field.fill("mine, longer");
  await sent({ comment: "theirs" });
  expect(await field.inputValue()).toBe("mine, longer");
  await page.locator(".toast .act", { hasText: "Use theirs" }).click();
  expect([await field.inputValue(), await comment()]).toEqual(["theirs", "theirs"]);
  expect(await page.locator(".toast").isHidden()).toBe(true);

  // Replaced, and the message is gone: Undo has it.
  await write("mine again");
  await sent({ comment: "theirs again" });
  await page.locator(".toast .x").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window as any).overlay.state === "idle");
  await page.locator('.dock .undo[aria-label*="replace your text of note 1"]:visible').click();
  expect(await comment()).toBe("mine again");
  expect(errors).toEqual([]);
  await page.close();
});

it("an add-on hears of a new note, of the colour picked in its box and of what is typed there", async () => {
  const { page, errors, last } = await drawn();
  expect(await last()).toMatchObject({ comment: "" });

  await page.locator('.comment .swatch[title="Green"]').click();
  expect(await last()).toMatchObject({ comment: "", color: "#30a46c" });

  await page.keyboard.type("make it bigger");
  await page.waitForFunction(() => (window as any).heard.at(-1)?.comment === "make it bigger");
  expect(await last()).toMatchObject({ color: "#30a46c" });
  expect(errors).toEqual([]);
  await page.close();
});
