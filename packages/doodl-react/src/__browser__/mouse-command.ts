/**
 * The `mouse` browser command (runs in Node, next to Playwright).
 *
 * Vitest's `userEvent.dragAndDrop` presses, moves and releases in one call, so
 * nothing can happen while the button is held. This command drives
 * Playwright's real mouse one step at a time: a test presses, moves, turns the
 * wheel (a trusted wheel event that scrolls what is under the pointer) or
 * scrolls a container itself, then releases. Points are client coordinates of
 * the test page; the command maps them onto the tester's iframe.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import type { BrowserCommand } from "vitest/node";

export type MouseOp =
  | { action: "move"; x: number; y: number; steps?: number }
  | { action: "down" | "up" }
  | { action: "wheel"; deltaY: number };

export const mouse: BrowserCommand<[MouseOp]> = async (ctx, op) => {
  if (ctx.provider.name !== "playwright") {
    throw new Error(`mouse: needs the playwright provider, not ${ctx.provider.name}`);
  }
  const { page } = ctx;
  switch (op.action) {
    case "down":
      await page.mouse.down();
      return;
    case "up":
      await page.mouse.up();
      return;
    case "wheel":
      await page.mouse.wheel(0, op.deltaY);
      return;
    case "move": {
      const frame = await ctx.frame();
      const box = await (await frame.frameElement()).boundingBox();
      if (!box) throw new Error("mouse: the tester iframe has no box");
      const width = await frame.evaluate(() => window.innerWidth);
      const k = width > 0 ? box.width / width : 1;
      await page.mouse.move(box.x + op.x * k, box.y + op.y * k, { steps: op.steps ?? 1 });
      return;
    }
  }
};
