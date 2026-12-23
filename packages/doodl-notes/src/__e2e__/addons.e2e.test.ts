/**
 * An add-on hears of everything a person does to a new note, in real Chromium with real input: that it was drawn, the
 * colour picked while its box is open, and what is typed in it. See `vitest.e2e.config.ts`.
 */
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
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

/** A page with an add-on on it, and a note just drawn around a button with this tool: its box is open. */
async function drawn(tool = "rect") {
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
  await page.locator(`.dock [data-tool="${tool}"]`).click();
  const at = (await target.boundingBox())!;
  const corners = [[-12, -12], [at.width + 12, -12], [at.width + 12, at.height + 12]] as const;
  await page.mouse.move(at.x - 12, at.y - 12);
  await page.mouse.down();
  // (A pen goes along the top and the right side, so it has a line to take hold of.)
  for (const [x, y] of tool === "freehand" ? corners : corners.slice(2)) await page.mouse.move(at.x + x, at.y + y, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => (window as any).overlay.state === "commenting");
  return { page, errors, last };
}

it("the box of a new note takes what someone else writes in it, and nothing is lost without a way back", async () => {
  const { page, errors } = await drawn();
  /** The note comes from elsewhere with this changed, as another browser sends it. */
  const sent = (change: { comment: string; color?: string }) =>
    page.evaluate((change) => (window as any).host.applyNotes(([first]: any[]) => ({ put: [{ ...first, ...change }] })), change);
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

  // And the box shows a colour that someone else gives it.
  await page.evaluate(() => (window as any).host.applyNotes(([first]: any[]) => ({ put: [{ ...first, color: "#3e63dd" }] })));
  expect(await page.locator('.comment .swatch[aria-pressed="true"]').evaluateAll((all) => all.map((each) => each.getAttribute("title")))).toEqual(["Blue"]);
  expect(errors).toEqual([]);
  await page.close();
});

it("hold the modifier for Select, and a change from elsewhere: a mark in the hand is not replaced, and the tool comes back", async () => {
  const { page, errors } = await drawn();
  const mod = (await page.evaluate(() => /Mac/.test(navigator.platform))) ? "Meta" : "Control";
  const pressed = (tool: string) => page.locator(`.dock [data-tool="${tool}"][aria-pressed="true"]`).waitFor();
  /** The colour of the first note, and where its mark is on the page (a mark that moves may be tied to another element). */
  const note = () =>
    page.evaluate(() => {
      const { color, target, shapes } = (window as any).host.getNotes()[0];
      return { color: color as string | undefined, x: target.box.x + shapes[0].x, y: target.box.y + shapes[0].y };
    });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window as any).overlay.state === "drawing");
  const was = await note();

  // The mark is pressed and dragged with the modifier held; the change waits for the release, and both are kept.
  await page.keyboard.down(mod);
  await pressed("select");
  const target = (await page.locator('[data-testid="free-cta"]').boundingBox())!;
  const at = { x: target.x - 12 + (target.width + 24) / 4, y: target.y - 12 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 4 });
  await page.evaluate(() => (window as any).host.applyNotes(([first]: any[]) => ({ put: [{ ...first, color: "#0000aa" }] })));
  expect((await note()).color).toBe(was.color);
  await page.mouse.move(at.x + 40, at.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await note()).color).toBe("#0000aa");
  const moved = await note();
  expect([moved.x - was.x, moved.y - was.y].map(Math.round)).toEqual([40, 20]);
  await page.keyboard.up(mod);
  await pressed("rect");

  // The note whose box is open goes while the modifier is held: the box closes, and the tool still comes back.
  await page.mouse.move(target.x - 60, target.y + 90);
  await page.mouse.down();
  await page.mouse.move(target.x + 10, target.y + 140, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => (window as any).overlay.state === "commenting");
  await page.keyboard.down(mod);
  await pressed("select");
  await page.evaluate(() => (window as any).host.applyNotes((notes: any[]) => ({ remove: [notes.at(-1).id] })));
  await page.waitForFunction(() => (window as any).overlay.state === "drawing");
  await page.keyboard.up(mod);
  await pressed("rect");
  expect(await page.locator(".badge").count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

for (const tool of ["freehand", "rect", "ellipse"]) {
  it(`with ${tool} on, the mark in the hand stays there when its note changes elsewhere, also in the middle of a drag`, async () => {
    const { page, errors } = await drawn(tool);
    /** The notes' colours, and where the first one's pin is. */
    const colors = () => page.evaluate(() => (window as any).host.getNotes().map((note: any) => note.color) as string[]);
    const pin = async () => (await page.locator(".badge").first().boundingBox())!;
    const recolor = (color: string) =>
      page.evaluate((color) => (window as any).host.applyNotes(([first]: any[]) => ({ put: [{ ...first, color }] })), color);
    /** The mark is in the hand, the box is open, and the tool is still the one that drew it. */
    const inHand = async (): Promise<void> => {
      expect(await page.evaluate(() => (window as any).overlay.state)).toBe("commenting");
      expect(await page.locator(".note.hand").count()).toBe(1);
      expect(await page.locator(`.dock [data-tool="${tool}"][aria-pressed="true"]`).count()).toBe(1);
    };
    /** A drag by (40, 20); `halfway` happens with the button down. */
    const target = (await page.locator('[data-testid="free-cta"]').boundingBox())!;
    const drag = async (from: { x: number; y: number }, halfway?: () => Promise<void>): Promise<void> => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 20, from.y + 10, { steps: 4 });
      await halfway?.();
      await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
      await page.mouse.up();
    };
    // (On the line at the top, a quarter of the way: in the middle is a handle, which resizes. An oval has no line there,
    // and is taken from inside its frame.)
    const line = { x: target.x + target.width / 4, y: tool === "ellipse" ? target.y + target.height / 2 : target.y - 12 };

    // At rest, and then in the middle of a drag: the change waits for the release, and both are kept.
    await recolor("#0000aa");
    await expect.poll(async () => (await colors())[0]).toBe("#0000aa");
    await inHand();
    const was = await pin();
    await drag(line, async () => {
      await recolor("#00aa00");
      expect((await colors())[0]).toBe("#0000aa");
    });
    await expect.poll(async () => (await colors())[0]).toBe("#00aa00");
    await inHand();
    await expect.poll(async () => Math.abs((await pin()).x - was.x - 40)).toBeLessThanOrEqual(2);
    expect(Math.abs((await pin()).y - was.y - 20)).toBeLessThanOrEqual(2);
    expect((await colors()).length).toBe(1);

    // It can be moved again, and a press away from it draws the next mark with the same tool.
    await drag({ x: line.x + 40, y: line.y + 20 });
    await expect.poll(async () => Math.abs((await pin()).x - was.x - 80)).toBeLessThanOrEqual(2);
    expect((await colors()).length).toBe(1);
    await page.mouse.move(target.x - 60, target.y + 120);
    await page.mouse.down();
    await page.mouse.move(target.x + 10, target.y + 170, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await colors()).length).toBe(2);
    await inHand();
    expect(errors).toEqual([]);
    await page.close();
  });
}

for (const [how, where] of [
  ["with its box open", "box"],
  ["selected with Select, with no box", "select"],
  ["selected, dragged by the inside of its frame, in a window that lost the focus", "blur"],
] as const) {
  it(`a note deleted elsewhere in the middle of a drag goes, mark and all, and the person is told (${how})`, async () => {
    const { page, errors } = await drawn();
    const target = (await page.locator('[data-testid="free-cta"]').boundingBox())!;
    // (The line at the top, off its middle, where a handle is.)
    const at = { x: target.x + target.width / 4, y: target.y - 12 };
    if (where !== "box") {
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => (window as any).overlay.state === "drawing");
      await page.locator('.dock [data-tool="select"]').click();
    }
    if (where === "blur") {
      await page.mouse.click(at.x, at.y);
      at.y = target.y + target.height / 2;
    }
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y + 10, { steps: 4 });
    // (The mark is in the hand also when a frame or another window takes the focus.)
    if (where === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.evaluate(() => (window as any).host.applyNotes((notes: any[]) => ({ remove: [notes[0].id] })));
    const count = () => page.evaluate(() => (window as any).host.getNotes().length as number);
    await page.waitForTimeout(50);
    expect(await count()).toBe(1);
    await page.mouse.move(at.x + 40, at.y + 20, { steps: 4 });
    await page.mouse.up();
    await expect.poll(count).toBe(0);
    expect(await page.locator(".toast").isVisible()).toBe(true);
    expect(await page.locator(".toast .msg").textContent()).toBe(`The note you had ${where === "box" ? "open" : "selected"} was deleted elsewhere.`);

    // Nothing of the mark is left on any canvas, and the session goes on.
    const painted = () =>
      page.evaluate(() =>
        [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll("canvas")].some((canvas) => {
          const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
          return data.some((value, i) => i % 4 === 3 && value > 64);
        }),
      );
    await expect.poll(painted).toBe(false);
    expect(await page.locator(".badge").count()).toBe(0);
    expect(await page.evaluate(() => (window as any).overlay.state)).toBe("drawing");
    expect(errors).toEqual([]);
    await page.close();
  });
}

/** Where the bar, the buttons in it and the panel are, on a page opened with this bar and two add-ons: one with an icon and a text, one with a text only. */
async function withButtons({ width, height, dock, dark = false }: { width: number; height: number; dock?: object; dark?: boolean }) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? "dark" : "light" });
  await context.addInitScript((dock) => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...(dock ? { dock } : {}) })), dock);
  const page = await context.newPage();
  await page.goto(tryout.url);
  await page.waitForFunction(() => (window as any).overlay !== undefined);
  const seen = () =>
    page.evaluate(async () => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const bar = root.querySelector(".dock")!;
      // (After the bar has grown into its other form, and what sits by it was put again.)
      while (bar.getAnimations().length) await new Promise(requestAnimationFrame);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const rect = (element: Element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom, width: right - left, height: bottom - top };
      };
      const panel = root.querySelector(".stack .panel");
      return {
        up: bar.classList.contains("up"),
        bar: rect(bar),
        buttons: [...bar.querySelectorAll<HTMLElement>("button")].filter((button) => button.offsetWidth).map((button) => ({ addon: button.dataset.addon, ...rect(button) })),
        texts: [...bar.querySelectorAll<HTMLElement>(".addon span")].map((text) => text.offsetWidth > 0),
        panel: panel ? rect(panel) : undefined,
      };
    });
  const bare = await seen();
  await page.evaluate(() => {
    const { overlay } = window as any;
    const button = (name: string, button: object) =>
      overlay.use({
        name,
        setup(host: any) {
          const run = () => host.openPanel({ title: "Far", content: document.createElement("p") });
          host.setButton({ ...button, run });
        },
      });
    button("both", { label: "Use on another site", icon: "globe", text: "Anywhere" });
    button("words", { label: "Share these notes", text: "Share" });
  });
  return { page, seen, bare };
}
type Box = { left: number; top: number; right: number; bottom: number };
const inside = (box: Box, outer: Box): boolean => box.left >= outer.left && box.top >= outer.top && box.right <= outer.right && box.bottom <= outer.bottom;
const apart = (a: Box, b: Box): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

for (const dark of [false, true]) {
  it(`the add-ons' buttons stand in the upright bar, beside their panel (${dark ? "dark" : "light"})`, async () => {
    const { page, seen, bare } = await withButtons({ width: 900, height: 800, dock: { corner: "bottom-right", dx: 16, dy: 16, up: true }, dark });
    expect(bare.up).toBe(true);
    const idle = await seen();
    expect(idle.up).toBe(true);
    // (The icon alone, so it is as wide as the bar's own; a text with no icon stays.)
    expect(idle.texts).toEqual([false, true]);
    // (Copy for agent, off with no notes, is the last one, below them.)
    const [both, words] = idle.buttons.slice(-3);
    expect([both!.addon, both!.width, both!.height, words!.addon, words!.height]).toEqual(["both", 36, 36, "words", 36]);
    // (In the middle of the column, like the bar's own.)
    const middle = (box: Box): number => (box.left + box.right) / 2;
    for (const button of [both!, words!]) expect(Math.abs(middle(button) - middle(idle.bar))).toBeLessThanOrEqual(1);
    expect(idle.buttons.every((button) => inside(button, idle.bar))).toBe(true);

    await page.locator(".dock .addon").first().click();
    const open = await seen();
    expect(inside(open.panel!, { left: 0, top: 0, right: 900, bottom: 800 })).toBe(true);
    expect(apart(open.panel!, open.bar)).toBe(true);
    const [back, text] = await page.locator(".stack .panel").evaluate((panel) => [getComputedStyle(panel).backgroundColor, getComputedStyle(panel).color]);
    expect([back, text].map((color) => Number(/\d+/.exec(color!)![0]) > 128)).toEqual(dark ? [false, true] : [true, false]);
    await page.keyboard.press("Escape");

    await page.locator(".dock .launcher").click();
    const adding = await seen();
    expect(adding.up).toBe(true);
    expect(adding.buttons.every((button) => inside(button, adding.bar))).toBe(true);
    expect(inside(adding.bar, { left: 0, top: 0, right: 900, bottom: 800 })).toBe(true);
    await page.context().close();
  });
}

it("on a phone-wide window the add-ons' buttons are in the bar's menu, and the bar is the one without them; one that is on stays in the bar", async () => {
  const { page, seen, bare } = await withButtons({ width: 375, height: 700 });
  const idle = await seen();
  expect(idle.bar).toEqual(bare.bar);
  expect(idle.buttons).toEqual(bare.buttons);
  await page.locator(".dock .handoff").click();
  expect((await page.locator(".menu .from-bar").allTextContents()).map((text) => text.trim())).toEqual(["Undo", "Redo", "Copy share link: no notes of your own yet", "Use on another site", "Share these notes"]);
  await page.locator(".menu .from-bar").nth(3).click();
  expect(await page.locator(".menu").count()).toBe(0);
  expect(await page.locator(".stack .panel").count(), "the add-on's panel").toBe(1);
  // Something that goes on must be seen: its button is in the bar then, on the same row.
  await page.evaluate(() => (window as any).overlay.use({ name: "going", setup: (host: any) => host.setButton({ label: "Live", text: "Live", on: true, run() {} }) }));
  const going = await seen();
  expect(going.buttons.filter(({ addon }) => addon).map(({ addon }) => addon)).toEqual(["going"]);
  expect(going.bar.height).toBe(bare.bar.height);
  expect(going.buttons.every((button) => inside(button, going.bar))).toBe(true);
  await page.context().close();
});

it("in a window a little wider than a phone the idle bar keeps the add-ons' buttons on its row, the adding bar has none, and nothing sticks out", async () => {
  for (const width of [601, 640, 700, 1100]) {
    const { page, seen, bare } = await withButtons({ width, height: 700 });
    const all = { left: 0, top: 0, right: width, bottom: 700 };
    const idle = await seen();
    expect(idle.bar.height).toBe(bare.bar.height);
    expect(inside(idle.bar, all), `the idle bar at ${width}`).toBe(true);
    expect(idle.buttons.filter((button) => !inside(button, idle.bar)), `idle buttons at ${width}`).toEqual([]);
    // (The idle bar is short: its own buttons and theirs stand on one row from 601 px up.)
    const [idleOwn, idleTheirs] = [idle.buttons.filter(({ addon }) => !addon), idle.buttons.filter(({ addon }) => addon)];
    expect(idleTheirs.length).toBe(2);
    expect(idleTheirs[0]!.top > Math.max(...idleOwn.map(({ bottom }) => bottom)), `a second row at ${width}`).toBe(false);
    await page.locator(".dock .launcher").click();
    const adding = await seen();
    expect(inside(adding.bar, all), `the adding bar at ${width}`).toBe(true);
    expect(adding.buttons.filter((button) => !inside(button, adding.bar)), `adding buttons at ${width}`).toEqual([]);
    // The adding bar has none of the add-ons' buttons, so it has one row and no more.
    expect(adding.buttons.filter(({ addon }) => addon), `add-on buttons while adding at ${width}`).toEqual([]);
    expect(adding.bar.height, `the adding bar's height at ${width}`).toBe(bare.bar.height);
    await page.context().close();
  }
});

for (const [name, width, dock] of [
  ["flat", 1100, undefined],
  ["standing", 900, { corner: "bottom-right", dx: 16, dy: 16, up: true }],
  ["in a narrow window that still has room for them", 560, undefined],
] as const) {
  it(`the add-ons' buttons are in the idle bar only, and come back in their place when Done is pressed (${name})`, async () => {
    const { page, seen } = await withButtons({ width, height: 800, ...(dock ? { dock } : {}) });
    const names = () => page.evaluate(() => [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock [data-addon]")].filter((button) => button.offsetWidth > 0).map((button) => button.dataset.addon));
    const idle = await seen();
    expect(await names()).toEqual(["both", "words"]);
    // An add-on's panel is open when adding starts: it stays, and so does what the add-on shows on the page.
    await page.locator(".dock .addon").first().click();
    expect(await page.locator(".stack .panel").count()).toBe(1);
    await page.locator(".dock .addon").nth(1).focus();
    // The toggle key from the add-on's button: the focus goes to the tools, as from any other control.
    await page.keyboard.press("Alt+Shift+D");
    await page.waitForFunction(() => (window as any).overlay.state === "drawing");
    expect(await names(), "while adding").toEqual([]);
    expect(await page.locator(".dock .addons").isVisible()).toBe(false);
    expect(await page.locator(".dock .addons").evaluate((group) => (group as HTMLElement).hidden)).toBe(true);
    expect(await page.locator(".stack .panel").count(), "the add-on's panel").toBe(1);
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.getAttribute("data-tool"))).not.toBeNull();
    const adding = await seen();
    expect(adding.buttons.filter(({ addon }) => addon)).toEqual([]);
    expect(adding.up).toBe(idle.up);
    // Done: they are back, in the same order and beside the same neighbours.
    await page.locator(".dock .done").click();
    await page.waitForFunction(() => (window as any).overlay.state === "idle");
    const back = await seen();
    expect(await names()).toEqual(["both", "words"]);
    expect(back.buttons.map(({ addon }) => addon ?? null)).toEqual(idle.buttons.map(({ addon }) => addon ?? null));
    expect(Math.round(back.bar.right)).toBe(Math.round(idle.bar.right));
    await page.context().close();
  });
}

it("people's discs fit the bar, lying and standing, and cover no initials", async () => {
  for (const up of [false, true]) {
    const { page, seen } = await withButtons({ width: 900, height: 800, dock: { corner: "bottom-right", dx: 16, dy: 16, ...(up ? { up } : {}) } });
    await page.evaluate(() => {
      (window as any).overlay.use({
        name: "people",
        setup(host: any) {
          const discs = ["AB", "CD", "EF", "WM"].map((text) => ({ text, color: "#2f5bea" }));
          host.setButton({ label: "Who is here", discs, text: "+2", on: true, run() {} });
        },
      });
    });
    const now = await seen();
    expect(now.up).toBe(up);
    expect(now.buttons.every((button) => inside(button, now.bar))).toBe(true);
    const { button, words, discs } = await page.locator('.dock [data-addon="people"]').evaluate((button) => {
      const rect = (of: { getBoundingClientRect(): DOMRect }) => {
        const { left, top, right, bottom } = of.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      return {
        button: rect(button),
        discs: [...button.querySelectorAll(".disc")].map(rect),
        words: [...button.querySelectorAll(".disc, .discs + span")].map((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return rect(range);
        }),
      };
    });
    expect(words.every((word) => inside(word, button))).toBe(true);
    // (Letters are lower than their line: what the next disc covers is measured from the middle of the line.)
    for (const [at, next] of discs.slice(1).entries()) {
      if (up) expect(next.top).toBeGreaterThan((words[at]!.top + words[at]!.bottom) / 2 + 4);
      else expect(next.left).toBeGreaterThanOrEqual(words[at]!.right - 1);
    }
    await page.context().close();
  }
});

/** The page has one note of its own (a box round a button), and the dock is idle again. */
async function withNote(page: Page): Promise<void> {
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
  await page.keyboard.type("A note");
  await page.keyboard.press("Control+Enter");
  await page.waitForFunction(() => (window as any).overlay.state === "drawing");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window as any).overlay.state === "idle");
}
/** What has the focus in the overlay: its class and its `data-tool` or `data-addon`. */
const focusedPart = (page: Page) =>
  page.evaluate(() => {
    const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement | null;
    return active ? `${active.className}|${active.dataset.tool ?? active.dataset.addon ?? ""}` : null;
  });

it("Copy for agent keeps the focus (and the same element) when the add-ons' buttons change, and an add-on's button keeps its own", async () => {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true })));
  const page = await context.newPage();
  await page.goto(tryout.url);
  await page.waitForFunction(() => (window as any).overlay !== undefined);
  await page.evaluate(() => {
    const host: Record<string, any> = ((window as any).hosts = {});
    for (const name of ["one", "two", "three"]) {
      (window as any).overlay.use({
        name,
        setup(each: any) {
          host[name] = each;
          each.setButton({ label: `Add-on ${name}`, text: name, run() {} });
        },
      });
    }
  });
  await withNote(page);
  const order = () => page.evaluate(() => [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".dock .addons > button")].map((button) => (button as HTMLElement).dataset.addon ?? "copy"));
  expect(await order()).toEqual(["one", "two", "three", "copy"]);

  // The focus is on Copy for agent: the set of buttons changes (one goes, one is new, the label of one changes) and it stays.
  await page.locator(".dock .copy").focus();
  await page.evaluate(() => {
    document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock .copy")!.setAttribute("data-same", "yes");
    const { hosts } = window as any;
    hosts.two.setButton(undefined);
    hosts.three.setButton({ label: "Add-on three, renamed", text: "three", run() {} });
    (window as any).overlay.use({ name: "four", setup: (each: any) => each.setButton({ label: "Add-on four", text: "four", run() {} }) });
  });
  await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".dock .addons > button").length === 4);
  expect(await order()).toEqual(["one", "three", "four", "copy"]);
  expect(await focusedPart(page)).toBe("quiet copy|");
  expect(await page.locator(".dock .copy").getAttribute("data-same")).toBe("yes");

  // The focus is on an add-on's button, one before it goes and another is added: the button that stays keeps it.
  await page.locator('.dock [data-addon="one"]').focus();
  await page.evaluate(() => {
    (window as any).hosts.three.setButton(undefined);
    (window as any).overlay.use({ name: "five", setup: (each: any) => each.setButton({ label: "Add-on five", text: "five", run() {} }) });
  });
  await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector('.dock [data-addon="five"]') !== null);
  expect(await order()).toEqual(["one", "four", "five", "copy"]);
  expect(await focusedPart(page)).toBe("quiet addon|one");
  await context.close();
});

for (const how of ["its close button", "Esc"] as const) {
  it(`an add-on's panel closed while adding leaves the focus on the active tool, not on the page (${how})`, async () => {
    const { page } = await withButtons({ width: 1100, height: 800 });
    await page.locator(".dock .addon").first().click();
    expect(await page.locator(".stack .panel").count()).toBe(1);
    // The panel has the focus; adding starts with the panel still open (the add-on's button is not in the adding bar).
    await page.locator(".dock .launcher").click();
    await page.waitForFunction(() => (window as any).overlay.state === "drawing");
    await page.keyboard.press("o");
    expect(await page.locator(".stack .panel").count()).toBe(1);
    await page.locator(".stack .panel .close-panel").focus();
    if (how === "its close button") await page.keyboard.press("Enter");
    else await page.keyboard.press("Escape");
    expect(await page.locator(".stack .panel").count()).toBe(0);
    // Still adding (Esc closes the panel first, one level at a time), with the focus on the tool chosen.
    expect(await page.evaluate(() => (window as any).overlay.state)).toBe("drawing");
    expect(await focusedPart(page)).toBe("tool|ellipse");
    // The keys go on working from there: P picks the pen and the focus follows.
    await page.keyboard.press("p");
    expect(await focusedPart(page)).toBe("tool|freehand");
    await page.context().close();
  });
}

it("an add-on's panel whose button went away leaves the focus on Add note when idle, and on the strip when the dock is folded", async () => {
  for (const folded of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true })));
    const page = await context.newPage();
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as any).overlay !== undefined);
    await page.evaluate(() => {
      (window as any).overlay.use({
        name: "gone",
        setup(host: any) {
          (window as any).gone = host;
          host.setButton({ label: "Gone", text: "Gone", run: () => host.openPanel({ title: "Gone", content: document.createElement("p") }) });
        },
      });
    });
    await page.locator('.dock [data-addon="gone"]').click();
    expect(await page.locator(".stack .panel").count()).toBe(1);
    // The add-on takes its button away while its panel is open (and the dock may be folded meanwhile).
    await page.evaluate(() => (window as any).gone.setButton(undefined));
    if (folded) {
      await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        (root.querySelector(".dock .handoff") as HTMLElement).click();
      });
      await page.locator(".menu .minimize").click();
      await page.waitForSelector(".dock.min");
      // (Minimizing took the focus out of the panel to the strip; put it back in the panel to close it from there.)
      await page.locator(".stack .panel .close-panel").focus();
    }
    await page.locator(".stack .panel .close-panel").press("Enter");
    expect(await page.locator(".stack .panel").count()).toBe(0);
    expect(await focusedPart(page)).toBe(folded ? "strip|" : "primary launcher|");
    await context.close();
  }
});
