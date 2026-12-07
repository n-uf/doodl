// @vitest-environment jsdom
/**
 * The undo and redo key matcher, as the council ruled it (engine stage 0b; n-uf/doodl#95, section 15 item 5, which
 * replaces section 3 rule 4's vague "layout where the letter is not z").
 *
 * One matcher runs undo and redo AND decides what `history: false` lets through:
 *   - an ASCII-letter `event.key` matches, case-insensitively ("Z" with Shift is redo, "Y" with Caps Lock is redo);
 *   - only when `event.key` is a letter outside ASCII ("я" on a Russian layout) does it fall back to `event.code`
 *     ("KeyZ", "KeyY");
 *   - a non-letter never falls back: on Dvorak the physical KeyZ gives ";", and Ctrl+; is not undo.
 * The same cases apply with Cmd on a Mac. With `history: false` every one of them is untouched: not prevented,
 * no command.
 *
 * Today's matcher lower-cases nothing: "Z" and "Y" match nothing, and a non-ASCII letter is never matched.
 * Each case below that fails today is a `test.fails`; the stage that adds the matcher to the key driver (stage 3,
 * `history` option included) turns each into a plain `test`. The cases that pass today stay plain. The `history`
 * option's name is the page-aware driver's (`history?: boolean`); the stage 3 builder may rename it, then this
 * file follows (the facade's `history?: false` reaches the driver at stage 6). The council confirmed the name in
 * section 16.1 item 8: `history?: boolean`, default `true`. See facade-parity/RULED.md.
 */

import { describe, expect, test } from "vitest";
import { KeyboardDriver, type KeyboardCommand } from "../keyboard-driver";

interface Layout {
  name: string;
  key: string;
  code: string;
  shift?: boolean;
  /** what the matcher must make of it */
  command: KeyboardCommand | null;
  /** today's matcher already agrees, with and without `history: false` */
  today: { default: boolean; historyFalse: boolean };
}

const CASES: Layout[] = [
  { name: "QWERTY Ctrl+Z", key: "z", code: "KeyZ", command: "undo", today: { default: true, historyFalse: false } },
  { name: "AZERTY Ctrl+Z (the Z key is KeyW)", key: "z", code: "KeyW", command: "undo", today: { default: true, historyFalse: false } },
  { name: "Dvorak, physical KeyZ (key ';')", key: ";", code: "KeyZ", command: null, today: { default: true, historyFalse: true } },
  { name: "Russian Ctrl+Z (key 'я')", key: "я", code: "KeyZ", command: "undo", today: { default: false, historyFalse: true } },
  { name: "Russian Ctrl+Y (key 'н')", key: "н", code: "KeyY", command: "redo", today: { default: false, historyFalse: true } },
  { name: "Ctrl+Shift+Z (key 'Z')", key: "Z", code: "KeyZ", shift: true, command: "redo", today: { default: false, historyFalse: true } },
  { name: "Ctrl+Y with Caps Lock (key 'Y')", key: "Y", code: "KeyY", command: "redo", today: { default: false, historyFalse: true } },
  // not in the council's table; follows from "an ASCII-letter key matches, case-insensitively"
  { name: "Ctrl+Z with Caps Lock (key 'Z', no Shift)", key: "Z", code: "KeyZ", command: "undo", today: { default: false, historyFalse: true } },
];

function run(layout: Layout, modifier: "ctrlKey" | "metaKey", history: boolean): { commands: KeyboardCommand[]; prevented: boolean } {
  const target = new EventTarget();
  const commands: KeyboardCommand[] = [];
  const driver = new KeyboardDriver(
    {
      onCommand: (command) => {
        commands.push(command);
        return true;
      },
    },
    { target, ...(history ? {} : { history: false }) } as never
  );
  const event = new KeyboardEvent("keydown", {
    key: layout.key,
    code: layout.code,
    shiftKey: layout.shift ?? false,
    [modifier]: true,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  driver.destroy();
  return { commands, prevented: event.defaultPrevented };
}

// Section 16.1 item 9: the handler's return decides the default. `true` and `undefined` (a void handler) prevent it;
// `false` leaves the key to the page. Develop's keyboard-driver.test.ts says the same; these agree with it (plain tests).
describe("what the handler returns decides whether the key's default is prevented", () => {
  const press = (result: boolean | undefined): { commands: KeyboardCommand[]; prevented: boolean } => {
    const target = new EventTarget();
    const commands: KeyboardCommand[] = [];
    const driver = new KeyboardDriver(
      {
        onCommand: ((command: KeyboardCommand) => {
          commands.push(command);
          return result;
        }) as never,
      },
      { target }
    );
    const event = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    driver.destroy();
    return { commands, prevented: event.defaultPrevented };
  };

  test("true prevents", () => expect(press(true)).toEqual({ commands: ["undo"], prevented: true }));
  test("undefined (a void handler) still prevents", () => expect(press(undefined)).toEqual({ commands: ["undo"], prevented: true }));
  test("false leaves the key to the page, the command is still reported", () =>
    expect(press(false)).toEqual({ commands: ["undo"], prevented: false }));
});

for (const modifier of ["ctrlKey", "metaKey"] as const) {
  describe(`the undo and redo matcher, with ${modifier === "ctrlKey" ? "Ctrl" : "Cmd"}`, () => {
    for (const layout of CASES) {
      const t = layout.today.default ? test : test.fails;
      t(`${layout.name}: ${layout.command ?? "no command"}${layout.today.default ? "" : " (flips at stage 3)"}`, () => {
        const { commands, prevented } = run(layout, modifier, true);
        expect(commands).toEqual(layout.command ? [layout.command] : []);
        expect(prevented).toBe(layout.command !== null);
      });
    }
  });

  describe(`with history: false, ${modifier === "ctrlKey" ? "Ctrl" : "Cmd"} undo and redo in every spelling are untouched`, () => {
    for (const layout of CASES) {
      const t = layout.today.historyFalse ? test : test.fails;
      t(`${layout.name}: not prevented, no command${layout.today.historyFalse ? "" : " (flips at stage 3)"}`, () => {
        const { commands, prevented } = run(layout, modifier, false);
        expect(commands).toEqual([]);
        expect(prevented).toBe(false);
      });
    }
  });
}
