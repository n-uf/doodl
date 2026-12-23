import { describe, expect, it } from "vitest";
import { createPhoneAddress, type AddressWindow, type PhonePlace } from "./address";

/** The two kinds of address a site may give the phone. */
const PLACES = {
  path: { url: "/phone", is: (l) => l.pathname === "/phone", home: () => "/" },
  fragment: { url: "#phone", is: (l) => l.hash === "#phone", home: (l) => l.pathname + l.search },
} satisfies Record<string, PhonePlace>;
type Kind = keyof typeof PLACES;

/** The Navigation API: whole, as WebKit 26 has it (it knows only the entry the page was loaded with), or none. */
type Api = "full" | "webkit" | "none";

/** A browser's history: traversals end later (`settle`), as the real ones do. `frame()` is a link followed in the framed page. */
function browser(start: string, { api = "full" as Api, refuse = false, kind = "path" as Kind } = {}) {
  const place = PLACES[kind];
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
  /** A fragment alone goes on the address there is. */
  const resolve = (url: string) => (url.startsWith("#") ? part(0) + part(1) + url : url);
  const push = (url: string, state: unknown) => {
    entries = [...entries.slice(0, at + 1), entry(resolve(url), state)];
    at = entries.length - 1;
  };
  const go = (to: number) => !refuse && to >= 0 && to < entries.length && pending.push(to);
  const full: AddressWindow["navigation"] = {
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
  };
  // as measured in WebKit 26.0: a step made by pushState is no entry, and until the next Back or Forward the current one
  // stays what it was; then it is none on such a step. Going to the current entry ends well and moves nothing. The pages
  // loaded before keep their entries over a reload.
  let known = [entries[at]!.key];
  let current: string | null = entries[at]!.key;
  const webkit: AddressWindow["navigation"] = {
    get currentEntry() {
      return current === null ? null : { key: current };
    },
    entries: () => known.map((key) => ({ key })),
    traverseTo: (key) => {
      if (key !== current && known.includes(key)) go(entries.findIndex((e) => e.key === key));
      const told = known.includes(key) ? Promise.resolve() : Promise.reject(new Error("InvalidStateError"));
      return { committed: told, finished: told };
    },
  };
  const win: AddressWindow = {
    history: {
      get state() {
        return entries[at]!.state;
      },
      get length() {
        return entries.length;
      },
      pushState: (state, _t, url) => push(String(url), state),
      replaceState: (state, _t, url) => void (entries[at] = { ...entries[at]!, url: resolve(String(url)), state }),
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
    navigation: { full, webkit, none: undefined }[api],
    setTimeout: (run) => {
      timers.set(++timerId, run);
      return timerId;
    },
    clearTimeout: (id) => void timers.delete(id),
    addEventListener: (type, run) => void listeners.push([type, run]),
    removeEventListener: (type, run) => void (listeners = listeners.filter(([t, r]) => t !== type || r !== run)),
  };
  let listeners: [string, (e: { persisted: boolean }) => void][] = [];
  const tell = (type: string) => listeners.filter(([t]) => t === type).forEach(([, run]) => run({ persisted: true }));
  let loads = 0;
  let address = createPhoneAddress(win, place, "load 0");
  return {
    get address() {
      return address;
    },
    /** The page is loaded anew: the history stays, the page's own memory does not. */
    reload: () => {
      timers.clear();
      current = entries[at]!.key;
      if (!known.includes(current)) known = [...known, current];
      address = createPhoneAddress(win, place, `load ${++loads}`);
    },
    /** Another page is opened, and Back brings this one from the browser's cache, as it was. */
    awayAndBack: () => {
      tell("pagehide");
      push("https://elsewhere.example/", null);
      at--;
      tell("pageshow");
    },
    listens: () => listeners.length,
    waits: () => timers.size,
    /** Ends the traversals under way; the last answer of `popped`. */
    settle: () => {
      let on: boolean | undefined;
      while (pending.length) {
        at = pending.shift()!;
        current = known.includes(entries[at]!.key) ? entries[at]!.key : null;
        on = address.popped();
      }
      return on;
    },
    move: (by: number) => go(at + by),
    /** The page's own router goes to an address. */
    go: (url: string) => push(url, null),
    // WebKit does not keep the page's own state on such a step
    frame: () => push(entries[at]!.url, api === "webkit" ? null : entries[at]!.state),
    timeUp: () => {
      for (const run of [...timers.values()]) run();
      timers.clear();
    },
    url: () => entries[at]!.url,
    urls: () => entries.map((e) => e.url),
    steps: () => at,
  };
}

describe.each<[string, Api, Kind]>([
  ["with the Navigation API", "full", "path"],
  ["with WebKit's", "webkit", "path"],
  ["without it", "none", "path"],
  ["with the Navigation API", "full", "fragment"],
  ["with WebKit's", "webkit", "fragment"],
  ["without it", "none", "fragment"],
])("the phone in the browser's history, %s (%s, %s)", (_name, api, kind) => {
  /** The phone's address, taken out from this one. */
  const out = (from: string) => (kind === "path" ? "/phone" : `${from.replace(/#.*/, "")}#phone`);

  it("leaves no step behind, however often it is opened", () => {
    const b = browser("/?a=1#top", { api, kind });
    for (let i = 0; i < 3; i++) {
      b.address.open();
      expect(b.url()).toBe(out("/?a=1"));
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

  it("leaves no step behind when it is opened on a step of the page's own", () => {
    const b = browser("/docs", { api, kind });
    b.go("/");
    b.move(-1);
    b.settle();
    b.move(1);
    b.settle();
    b.address.open();
    b.address.leave();
    expect(b.settle()).toBe(false);
    expect([b.url(), b.steps()]).toEqual(["/", 2]);
  });

  it("replaces the address of a visitor who landed on the phone's", () => {
    const b = browser(out("/"), { api, kind });
    b.address.leave();
    expect(b.urls()).toEqual(["https://elsewhere.example/", "/"]);
    expect(b.settle()).toBeUndefined();
    b.address.open();
    b.address.leave();
    b.settle();
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("stays clean when it is opened again before the step back has ended", () => {
    const b = browser("/", { api, kind });
    b.address.open();
    b.address.leave();
    b.address.open();
    expect(b.settle()).toBe(true);
    expect([b.url(), b.steps()]).toEqual([out("/"), 2]);
    // and closed, opened, closed at once
    b.address.leave();
    b.address.open();
    b.address.leave();
    expect(b.settle()).toBe(false);
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
  });

  it("follows the browser's own Back", () => {
    const b = browser("/", { api, kind });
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
    const b = browser("/", { api, kind, refuse: true });
    b.address.open();
    b.address.leave();
    expect(b.url()).toBe(out("/"));
    await refusal(b);
    expect(b.url()).toBe("/");
  });

  it("leaves an address alone that was opened again before the refusal, or whose page is taken down", async () => {
    const b = browser("/", { api, kind, refuse: true });
    b.address.open();
    b.address.leave();
    b.address.open();
    await refusal(b);
    expect(b.url()).toBe(out("/"));
    b.address.leave();
    b.address.destroy();
    expect(b.waits()).toBe(0);
    await refusal(b);
    expect(b.url()).toBe(out("/"));
  });

  it("never times a step back to a page that has to load, after a reload", () => {
    const b = browser("/?a=1", { api, kind });
    b.address.open();
    b.reload();
    b.address.leave();
    expect(b.waits()).toBe(0);
    // with the whole API the way back is under way, however slow; else the address is replaced at once
    expect(b.url()).toBe(api === "full" ? out("/?a=1") : "/?a=1");
    b.settle();
    expect(b.url()).toBe("/?a=1");
  });

  it("ends where it was opened after a reload, not on the page loaded before that", () => {
    const b = browser("/docs", { api, kind });
    b.go("/");
    b.address.open();
    b.reload();
    b.address.leave();
    b.settle();
    expect(b.url()).toBe("/");
    // and once more, from there
    b.address.open();
    b.address.leave();
    b.settle();
    expect(b.url()).toBe("/");
  });

  it("knows after a reload where it was opened, also after a page followed inside", () => {
    const b = browser("/?a=1", { api, kind });
    b.address.open();
    b.reload();
    b.frame();
    b.address.leave();
    b.settle();
    expect(b.url()).toBe("/?a=1");
  });
});

describe("the page comes back from the browser's cache", () => {
  it.each<Api>(["full", "webkit", "none"])("and the phone still goes back to where it was taken out (%s)", (api) => {
    const b = browser("/", { api });
    b.address.open();
    b.awayAndBack();
    b.address.leave();
    expect(b.settle()).toBe(false);
    expect([b.url(), b.steps()]).toEqual(["/", 1]);
    b.address.destroy();
    expect(b.listens()).toBe(0);
  });

  it.each<Api>(["webkit", "none"])("but a step made inside the phone before that is not forgotten (%s)", (api) => {
    const b = browser("/", { api });
    b.address.open();
    b.frame();
    b.awayAndBack();
    b.address.leave();
    expect(b.settle()).toBeUndefined();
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

  it.each<Api>(["webkit", "none"])("never make a browser that can't name its steps go back inside the phone (%s)", (api) => {
    const b = browser("/?a=1", { api });
    b.address.open();
    b.frame();
    b.address.leave();
    expect(b.settle()).toBeUndefined();
    expect(b.url()).toBe("/?a=1");
  });
});
