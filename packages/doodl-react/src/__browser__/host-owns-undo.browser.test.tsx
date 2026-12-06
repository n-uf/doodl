/**
 * `history: false` in a real browser (i1283): the undo and redo keys reach the host.
 *
 * The two-page fixture with `history: false`, real keys through Vitest browser's
 * `userEvent` (Playwright), and the host's own listeners on an ancestor of the
 * document root and on the window. For every spelling (Ctrl and Cmd; Z,
 * Shift+Z and Y) each listener hears the key, not default-prevented, and the
 * marks do not change. Delete stays the document's.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountTwoPageFixture, type MountedFixture, type PageNumber } from "./two-page-fixture";

interface Point {
  x: number;
  y: number;
}

type PositionedClick = Parameters<typeof userEvent.click>[1] & { position: Point };
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));

let fx: MountedFixture | null = null;
const heard: { where: "ancestor" | "window"; key: string; prevented: boolean }[] = [];
const UNDO_REDO_KEYS = new Set(["z", "Z", "y", "Y"]);
let ancestor: HTMLElement | null = null;

const onAncestor = (e: KeyboardEvent): void => {
  if (UNDO_REDO_KEYS.has(e.key)) heard.push({ where: "ancestor", key: e.key, prevented: e.defaultPrevented });
};
const onWindow = (e: KeyboardEvent): void => {
  if (UNDO_REDO_KEYS.has(e.key)) heard.push({ where: "window", key: e.key, prevented: e.defaultPrevented });
};

async function drag(page: PageNumber, from: Point, to: Point): Promise<void> {
  const canvas = fx!.canvas(page);
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await settle();
}

async function click(page: PageNumber, at: Point): Promise<void> {
  await userEvent.click(fx!.canvas(page), { position: { x: at.x, y: at.y } } as PositionedClick);
  await settle();
}

const allShapes = (): DrawShape[] => [...fx!.controller(1).getShapes(), ...fx!.controller(2).getShapes()];

beforeEach(async () => {
  fx = await mountTwoPageFixture({ scale: 1, tool: "rect", history: false });
  heard.length = 0;
  ancestor = fx.root().parentElement;
  ancestor?.addEventListener("keydown", onAncestor);
  window.addEventListener("keydown", onWindow);
});

afterEach(() => {
  ancestor?.removeEventListener("keydown", onAncestor);
  window.removeEventListener("keydown", onWindow);
  fx?.unmount();
  fx = null;
});

describe("history: false in a real browser", () => {
  it("every undo and redo spelling reaches the host's ancestor and window listeners, unprevented, and changes nothing", async () => {
    await drag(1, { x: 30, y: 30 }, { x: 130, y: 100 });
    await drag(2, { x: 50, y: 60 }, { x: 200, y: 150 });
    await fx!.update({ tool: "select" });
    await click(2, { x: 120, y: 100 }); // selects the page-2 mark, focus in the root
    expect(allShapes()).toHaveLength(2);
    expect(fx!.doc.canUndo(), "no history").toBe(false);
    const before = JSON.stringify(allShapes());

    const spellings: [string, string][] = [
      ["Ctrl+Z", "{Control>}z{/Control}"],
      ["Cmd+Z", "{Meta>}z{/Meta}"],
      ["Ctrl+Shift+Z", "{Control>}{Shift>}z{/Shift}{/Control}"],
      ["Cmd+Shift+Z", "{Meta>}{Shift>}z{/Shift}{/Meta}"],
      ["Ctrl+Y", "{Control>}y{/Control}"],
      ["Cmd+Y", "{Meta>}y{/Meta}"],
    ];
    for (const [name, keys] of spellings) {
      heard.length = 0;
      await userEvent.keyboard(keys);
      await settle();
      expect(
        heard.map((h) => [h.where, h.prevented]),
        `${name}: heard by the host's ancestor and window listeners, not prevented`,
      ).toEqual([
        ["ancestor", false],
        ["window", false],
      ]);
      expect(JSON.stringify(allShapes()), `${name}: nothing changes`).toBe(before);
    }

    // another key stays the document's
    await userEvent.keyboard("{Delete}");
    await settle();
    expect(allShapes(), "Delete still deletes the selected mark").toHaveLength(1);
  });
});
