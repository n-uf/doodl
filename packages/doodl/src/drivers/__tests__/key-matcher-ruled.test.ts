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
 * Stage 3 added the matcher and the `history` option to the key driver (the council confirmed the name in
 * section 16.1 item 8: `history?: boolean`, default `true`), so every case here is a plain `test`. The facade's
 * `history?: false` reaches the driver at stage 6. See facade-parity/RULED.md.
 */

import { describe, expect, test } from "vitest";
import { KeyboardDriver, type KeyboardCommand } from "../keyboard-driver";

interface Layout {
  name: string;
  key: string;
  code: string;
  shift?: boolean;
  /** Alt held too (AltGr on Windows reports Ctrl and Alt together) */
  alt?: boolean;
  /** what the matcher must make of it */
  command: KeyboardCommand | null;
}

const CASES: Layout[] = [
  { name: "QWERTY Ctrl+Z", key: "z", code: "KeyZ", command: "undo" },
  { name: "AZERTY Ctrl+Z (the Z key is KeyW)", key: "z", code: "KeyW", command: "undo" },
  { name: "Dvorak, physical KeyZ (key ';')", key: ";", code: "KeyZ", command: null },
  { name: "Russian Ctrl+Z (key 'я')", key: "я", code: "KeyZ", command: "undo" },
  { name: "Russian Ctrl+Y (key 'н')", key: "н", code: "KeyY", command: "redo" },
  { name: "Ctrl+Shift+Z (key 'Z')", key: "Z", code: "KeyZ", shift: true, command: "redo" },
  { name: "Ctrl+Y with Caps Lock (key 'Y')", key: "Y", code: "KeyY", command: "redo" },
  // not in the council's table; follow from "an ASCII-letter key matches, case-insensitively" and the plain Ctrl+Y
  { name: "Ctrl+Z with Caps Lock (key 'Z', no Shift)", key: "Z", code: "KeyZ", command: "undo" },
  { name: "Ctrl+Shift+Y (key 'Y')", key: "Y", code: "KeyY", shift: true, command: "redo" },
  { name: "Greek Ctrl+Z (key 'ζ')", key: "ζ", code: "KeyZ", command: "undo" },
  { name: "a non-letter on the Y position never falls back (key '1', code KeyY)", key: "1", code: "KeyY", command: null },
  { name: "a named key on the Z position never falls back (key 'Dead', code KeyZ)", key: "Dead", code: "KeyZ", command: null },
  // extends the table of section 15 item 5: the fallback is for a layout's letter, never for an AltGr character
  { name: "Ctrl+Alt+Z (key 'z', Alt held): the ASCII path ignores Alt, as before", key: "z", code: "KeyZ", alt: true, command: "undo" },
  { name: "Polish AltGr+Z (key 'ż', code KeyZ, Ctrl and Alt): no fallback", key: "ż", code: "KeyZ", alt: true, command: null },
  { name: "Polish AltGr+Shift+Z (key 'Ż', code KeyZ, Ctrl and Alt): no fallback", key: "Ż", code: "KeyZ", shift: true, alt: true, command: null },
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
    { target, history }
  );
  const event = new KeyboardEvent("keydown", {
    key: layout.key,
    code: layout.code,
    shiftKey: layout.shift ?? false,
    altKey: layout.alt ?? false,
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
      test(`${layout.name}: ${layout.command ?? "no command"}`, () => {
        const { commands, prevented } = run(layout, modifier, true);
        expect(commands).toEqual(layout.command ? [layout.command] : []);
        expect(prevented).toBe(layout.command !== null);
      });
    }
  });

  describe(`with history: false, ${modifier === "ctrlKey" ? "Ctrl" : "Cmd"} undo and redo in every spelling are untouched`, () => {
    for (const layout of CASES) {
      test(`${layout.name}: not prevented, no command`, () => {
        const { commands, prevented } = run(layout, modifier, false);
        expect(commands).toEqual([]);
        expect(prevented).toBe(false);
      });
    }
  });
}

describe("history: false only releases the undo and redo keys", () => {
  test("Delete, Backspace and Escape are still commands, and select-all and the arrows still reach onExtendedCommand", () => {
    const target = new EventTarget();
    const commands: KeyboardCommand[] = [];
    const extended: unknown[] = [];
    const driver = new KeyboardDriver(
      {
        onCommand: (command) => {
          commands.push(command);
          return true;
        },
        onExtendedCommand: (command) => {
          extended.push(command);
          return true;
        },
      },
      { target, history: false }
    );
    const keys: Array<[string, KeyboardEventInit]> = [
      ["Delete", {}],
      ["Backspace", {}],
      ["Escape", {}],
      ["a", { ctrlKey: true }],
      ["ArrowLeft", {}],
    ];
    for (const [key, init] of keys) {
      const event = new KeyboardEvent("keydown", { key, ...init, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    driver.destroy();
    expect(commands).toEqual(["delete", "delete", "escape"]);
    expect(extended).toEqual(["selectAll", { nudge: [-1, 0] }]);
  });
});
