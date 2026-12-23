import { describe, expect, it } from "vitest";
import { createPhoneAddress, type AddressWindow } from "./phone-address";

/** A browser's history: traversals end later (`settle`), as the real ones do. `frame()` is a link followed in the framed page. */
function browser(start: string, { api = true, refuse = false } = {}) {
  let keys = 0;
  const entry = (url: string, state: unknown = null) => ({ url, state, key: `k${keys++}` });
  let entries = [entry("https://elsewhere.example/"), entry(start)];
  let at = 1;
  const pending: number[] = [];
  const timers = new Map<number, () => void>();
  let timerId = 0;
  const part = (i: 0 | 1 | 2) => {
    const [, path = "/", search = "", hash = ""] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(entries[at]!.url)!;
    return [path, search, hash][i]!;
  };
  const push = (url: string, state: unknown) => {
    entries = [...entries.slice(0, at + 1), entry(url, state)];
    at = entries.length - 1;
  };
  const go = (to: number) => !refuse && to >= 0 && to < entries.length && pending.push(to);
  const win: AddressWindow = {
    history: {
      get state() {
        return entries[at]!.state;
      },
      get length() {
        return entries.length;
      },
      pushState: (state, _t, url) => push(String(url), state),
      replaceState: (state, _t, url) => void (entries[at] = { ...entries[at]!, url: String(url), state }),
      back: () => void go(at - 1),
    },
    location: {
      get pathname() {
        return part(0);
      },
      get search() {
        return part(1);
      },
      get hash() {
        return part(2);
      },
    },
    navigation: api
      ? {
          get currentEntry() {
            return entries[at]!;
          },
          entries: () => entries,
          traverseTo: (key) => {
            go(entries.findIndex((e) => e.key === key));
            return { committed: Promise.resolve(), finished: Promise.resolve() };
          },
        }
      : undefined,
    setTimeout: (run) => {
      timers.set(++timerId, run);
      return timerId;
    },
    clearTimeout: (id) => void timers.delete(id),
  };
  const address = createPhoneAddress(win);
  return {
    address,
    /** Ends the traversals under way; the last answer of `popped`. */
    settle: () => {
      let on: boolean | undefined;
      while (pending.length) {
        at = pending.shift()!;
        on = address.popped();
      }
      return on;
    },
    move: (by: number) => go(at + by),
    frame: () => push(entries[at]!.url, entries[at]!.state),
    timeUp: () => {
      for (const run of [...timers.values()]) run();
      timers.clear();
    },
    url: () => entries[at]!.url,
    urls: () => entries.map((e) => e.url),
    steps: () => at,
  };
}

describe.each([
  ["with the Navigation API", true],
  ["without it", false],
])("the phone view in the browser's history, %s", (_name, api) => {
  it("leaves no step behind, however often it is opened", () => {
    const b = browser("/?a=1#top", { api });
    for (let i = 0; i < 3; i++) {
      b.address.open();
      expect(b.url()).toBe("/phone");
      b.address.leave();
      expect(b.settle()).toBe(false);
      expect(b.url()).toBe("/?a=1#top");
      expect(b.steps()).toBe(1);
    }
    // Back leaves the site, Forward opens the phone again
    b.move(1);
    expect(b.settle()).toBe(true);
    b.address.leave();
    b.settle();
    expect(b.steps()).toBe(1);
  });

  it("replaces the address of a visitor who landed on /phone", () => {
    const b = browser("/phone", { api });
    b.address.leave();
    expect(b.urls()).toEqual(["https://elsewhere.example/", "/"]);
    expect(b.settle()).toBeUndefined();
    b.address.open();
    b.address.leave();
    b.settle();
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("stays clean when it is opened again before the step back has ended", () => {
    const b = browser("/", { api });
    b.address.open();
    b.address.leave();
    b.address.open();
    expect(b.settle()).toBe(true);
    expect([b.url(), b.steps()]).toEqual(["/phone", 2]);
    // and closed, opened, closed at once
    b.address.leave();
    b.address.open();
    b.address.leave();
    expect(b.settle()).toBe(false);
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("follows the browser's own Back", () => {
    const b = browser("/", { api });
    b.address.open();
    b.move(-1);
    expect(b.settle()).toBe(false);
    b.address.leave();
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("puts the address right when the browser refuses the step back", () => {
    const b = browser("/", { api, refuse: true });
    b.address.open();
    b.address.leave();
    expect(b.url()).toBe("/phone");
    b.timeUp();
    expect(b.url()).toBe("/");
  });
});

describe("pages followed inside the phone", () => {
  it("are skipped on the way back", () => {
    const b = browser("/");
    b.address.open();
    b.frame();
    b.frame();
    b.address.leave();
    expect(b.settle()).toBe(false);
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("never make a browser without the Navigation API go back inside the phone", () => {
    const b = browser("/", { api: false });
    b.address.open();
    b.frame();
    b.address.leave();
    expect(b.settle()).toBeUndefined();
    expect(b.url()).toBe("/");
  });
});
