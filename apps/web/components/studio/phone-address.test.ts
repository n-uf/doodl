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
            // a refusal is told; a step to another document is told nothing, as this one is gone by then
            const told = refuse ? Promise.reject(new Error("AbortError")) : new Promise<void>(() => {});
            return { committed: told, finished: told };
          },
        }
      : undefined,
    setTimeout: (run) => {
      timers.set(++timerId, run);
      return timerId;
    },
    clearTimeout: (id) => void timers.delete(id),
  };
  let loads = 0;
  let address = createPhoneAddress(win, "load 0");
  return {
    get address() {
      return address;
    },
    /** The page is loaded anew: the history stays, the page's own memory does not. */
    reload: () => {
      timers.clear();
      address = createPhoneAddress(win, `load ${++loads}`);
    },
    waits: () => timers.size,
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

  /** Lets a refusal be told: at once by the Navigation API, else by the time that passes. */
  const refusal = async (b: ReturnType<typeof browser>) => {
    b.timeUp();
    await Promise.resolve();
    await Promise.resolve();
  };

  it("puts the address right when the browser refuses the step back", async () => {
    const b = browser("/", { api, refuse: true });
    b.address.open();
    b.address.leave();
    expect(b.url()).toBe("/phone");
    await refusal(b);
    expect(b.url()).toBe("/");
  });

  it("leaves an address alone that was opened again before the refusal, or whose page is taken down", async () => {
    const b = browser("/", { api, refuse: true });
    b.address.open();
    b.address.leave();
    b.address.open();
    await refusal(b);
    expect(b.url()).toBe("/phone");
    b.address.leave();
    b.address.destroy();
    expect(b.waits()).toBe(0);
    await refusal(b);
    expect(b.url()).toBe("/phone");
  });

  it("never times a step back to a page that has to load, after a reload on /phone", () => {
    const b = browser("/?a=1", { api });
    b.address.open();
    b.reload();
    b.address.leave();
    expect(b.waits()).toBe(0);
    // with the API the way back is under way, however slow; without it the address is replaced at once
    expect(b.url()).toBe(api ? "/phone" : "/?a=1");
    b.settle();
    expect(b.url()).toBe("/?a=1");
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
