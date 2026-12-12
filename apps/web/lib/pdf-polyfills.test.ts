/* eslint-disable @typescript-eslint/no-explicit-any -- the values come out of another realm */
import { runInContext, createContext } from "node:vm";
import { describe, expect, test } from "vitest";
import { installPdfPolyfills, pdfPolyfillsNeeded } from "./pdf-polyfills";

/** A fresh realm (its own built-ins) with the given names removed, then the polyfills installed from their source text. */
function realm(strip: boolean): any {
  class TestURL extends URL {}
  class TestStream extends (ReadableStream as unknown as new (...args: unknown[]) => object) {}
  class TestBlob extends Blob {}
  class TestResponse extends Response {}
  const ctx: any = createContext({ URL: TestURL, ReadableStream: TestStream, Blob: TestBlob, Response: TestResponse });
  if (strip) {
    runInContext(
      `delete Promise.try; delete Promise.withResolvers; delete Math.sumPrecise; delete Uint8Array.fromBase64;
       delete Uint8Array.prototype.toBase64; delete Uint8Array.prototype.toHex;
       delete Map.prototype.getOrInsert; delete Map.prototype.getOrInsertComputed;
       delete WeakMap.prototype.getOrInsert; delete WeakMap.prototype.getOrInsertComputed;
       const IteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
       for (const name of ["map", "filter", "take", "drop", "flatMap", "reduce", "toArray", "forEach", "some", "every", "find", "join", "constructor"]) delete IteratorPrototype[name];
       delete globalThis.Iterator;`,
      ctx,
    );
    Object.defineProperty(TestURL, "parse", { value: undefined, configurable: true });
    Object.defineProperty(TestBlob.prototype, "bytes", { value: undefined, configurable: true, writable: true });
    Object.defineProperty(TestResponse.prototype, "bytes", { value: undefined, configurable: true, writable: true });
    // (the subclass's prototype shadows the native iteration methods, so the polyfill sees them missing)
    Object.defineProperty(TestStream.prototype, "values", { value: undefined, configurable: true, writable: true });
    Object.defineProperty(TestStream.prototype, Symbol.asyncIterator, { value: undefined, configurable: true, writable: true });
  }
  return ctx;
}

const install = (ctx: any): void => {
  // the worker gets the polyfills as source text: the test installs them the same way
  // (strict, as the module and the worker's module are)
  runInContext(`"use strict"; (${installPdfPolyfills.toString()})()`, ctx);
};

/** The name of what `fn` throws: an error from another realm is not an instance of this realm's classes. */
const thrown = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as Error).name;
  }
  return undefined;
};

const stripped = realm(true);
install(stripped);
const ev = (code: string): any => runInContext(`{ ${code} }`, stripped); // (a block: its own names)

describe("installPdfPolyfills (a realm without the built-ins)", () => {
  test("each is a non-enumerable function with the native name", () => {
    for (const [target, name, length] of [
      ["Promise", "try", 1],
      ["Promise", "withResolvers", 0],
      ["Blob.prototype", "bytes", 0],
      ["Response.prototype", "bytes", 0],
      ["URL", "parse", 1],
      ["Map.prototype", "getOrInsert", 2],
      ["Map.prototype", "getOrInsertComputed", 2],
      ["WeakMap.prototype", "getOrInsert", 2],
      ["WeakMap.prototype", "getOrInsertComputed", 2],
      ["Math", "sumPrecise", 1],
      ["Uint8Array", "fromBase64", 1],
      ["Uint8Array.prototype", "toBase64", 0],
      ["Uint8Array.prototype", "toHex", 0],
      ["ReadableStream.prototype", "values", 0],
      ["Iterator", "from", 1],
      ["Iterator.prototype", "map", 1],
      ["Iterator.prototype", "filter", 1],
      ["Iterator.prototype", "take", 1],
      ["Iterator.prototype", "drop", 1],
      ["Iterator.prototype", "flatMap", 1],
      ["Iterator.prototype", "reduce", 1],
      ["Iterator.prototype", "toArray", 0],
      ["Iterator.prototype", "forEach", 1],
      ["Iterator.prototype", "some", 1],
      ["Iterator.prototype", "every", 1],
      ["Iterator.prototype", "find", 1],
    ] as const) {
      const d = ev(`Object.getOwnPropertyDescriptor(${target === "URL" ? "globalThis.URL" : target}, "${name}")`);
      expect(d, `${target}.${name}`).toBeTruthy();
      expect(d.enumerable).toBe(false);
      expect(d.value.name).toBe(name);
      expect(d.value.length, `${target}.${name}.length`).toBe(length);
    }
  });

  test("Promise.try runs the callback now, with arguments, and turns a throw into a rejection", async () => {
    expect(ev(`let log = []; Promise.try((a, b) => log.push(a + b), 1, 2); log`)).toEqual([3]);
    expect(await ev(`Promise.try(() => 7)`)).toBe(7);
    await expect(ev(`Promise.try(() => { throw new Error("x"); })`)).rejects.toThrow("x");
    expect(await ev(`Promise.try(() => Promise.resolve(5))`)).toBe(5);
    expect(thrown(() => ev(`Promise.try.call(1, () => 1)`))).toBe("TypeError");
  });

  test("URL.parse returns a URL, or null", () => {
    expect(ev(`URL.parse("https://a.test/x?y=1").href`)).toBe("https://a.test/x?y=1");
    expect(ev(`URL.parse("/x", "https://a.test/b/").href`)).toBe("https://a.test/x");
    expect(ev(`URL.parse("not a url")`)).toBeNull();
    expect(ev(`URL.parse("/x")`)).toBeNull();
  });

  test("Promise.withResolvers hands out a promise with its resolve and reject", async () => {
    expect(await ev(`const r = Promise.withResolvers(); r.resolve(4); r.promise`)).toBe(4);
    await expect(ev(`const r = Promise.withResolvers(); r.reject(new Error("no")); r.promise`)).rejects.toThrow("no");
    expect(thrown(() => ev(`Promise.withResolvers.call(1)`))).toBe("TypeError");
  });

  test("Blob and Response bytes() read into a Uint8Array", async () => {
    expect(Array.from(await ev(`new Blob(["ab"]).bytes()`))).toEqual([97, 98]);
    expect(Array.from(await ev(`new Response("cd").bytes()`))).toEqual([99, 100]);
  });

  test("Map and WeakMap getOrInsert and getOrInsertComputed", () => {
    expect(
      ev(`const m = new Map(); const a = m.getOrInsert("k", 1); const b = m.getOrInsert("k", 2); [a, b, m.size]`),
    ).toEqual([1, 1, 1]);
    expect(
      ev(`const m = new Map(); let n = 0; const f = (k) => { n++; return k + "!"; };
          [m.getOrInsertComputed("k", f), m.getOrInsertComputed("k", f), n]`),
    ).toEqual(["k!", "k!", 1]);
    expect(ev(`const m = new Map(); m.getOrInsertComputed(-0, () => 1); Object.is([...m.keys()][0], 0)`)).toBe(true);
    // the callback may add the key itself: the computed value wins, as in the proposal
    expect(ev(`const m = new Map(); m.getOrInsertComputed("k", () => { m.set("k", 1); return 2; }); m.get("k")`)).toBe(2);
    expect(ev(`let seen; new Map().getOrInsertComputed(-0, (k) => { seen = Object.is(k, 0); return 1; }); seen`)).toBe(true);
    expect(thrown(() => ev(`new Map().getOrInsertComputed("k", 1)`))).toBe("TypeError");
    // a WeakMap key that cannot be held is refused before the callback runs
    expect(ev(`let ran = false; try { new WeakMap().getOrInsertComputed(1, () => { ran = true; }); } catch {} ran`)).toBe(false);
    expect(ev(`const o = {}; const w = new WeakMap(); [w.getOrInsert(o, 1), w.getOrInsertComputed(o, () => 2)]`)).toEqual([1, 1]);
    expect(thrown(() => ev(`new WeakMap().getOrInsert(1, 1)`))).toBe("TypeError");
    expect(thrown(() => ev(`Map.prototype.getOrInsert.call({}, 1, 1)`))).toBe("TypeError");
  });

  describe("ReadableStream async iteration", () => {
    test("for await reads every chunk, and the stream's own async iterator is the same function as values", () => {
      expect(ev(`ReadableStream.prototype[Symbol.asyncIterator] === ReadableStream.prototype.values`)).toBe(true);
    });

    test("for await reads every chunk in order", async () => {
      const out = await ev(`(async () => {
        const stream = new ReadableStream({ start(c) { c.enqueue(1); c.enqueue(2); c.enqueue(3); c.close(); } });
        const seen = [];
        for await (const chunk of stream) seen.push(chunk);
        return seen;
      })()`);
      expect(Array.from(out)).toEqual([1, 2, 3]);
    });

    test("leaving the loop early cancels the stream; preventCancel keeps it open", async () => {
      const cancelled = await ev(`(async () => {
        let reason = "none";
        const stream = new ReadableStream({ pull(c) { c.enqueue(1); }, cancel() { reason = "cancelled"; } });
        for await (const chunk of stream) break;
        return reason;
      })()`);
      expect(cancelled).toBe("cancelled");
      const kept = await ev(`(async () => {
        let reason = "none";
        const stream = new ReadableStream({ pull(c) { c.enqueue(1); }, cancel() { reason = "cancelled"; } });
        for await (const chunk of stream.values({ preventCancel: true })) break;
        return [reason, stream.locked];
      })()`);
      expect(Array.from(kept)).toEqual(["none", false]);
    });

    test("an error in the stream rejects the loop and releases the lock", async () => {
      const out = await ev(`(async () => {
        const stream = new ReadableStream({ start(c) { c.enqueue(1); c.error(new Error("boom")); } });
        let message = "";
        try { for await (const chunk of stream) {} } catch (e) { message = e.message; }
        return [message, stream.locked];
      })()`);
      expect(Array.from(out)).toEqual(["boom", false]);
    });

    test("a locked stream throws a TypeError", () => {
      expect(thrown(() => ev(`const s = new ReadableStream(); s.getReader(); s.values()`))).toBe("TypeError");
    });
  });

  describe("Math.sumPrecise", () => {
    const sum = (xs: unknown): number => ev(`Math.sumPrecise(${JSON.stringify(xs)})`);
    test("the special cases", () => {
      expect(Object.is(ev(`Math.sumPrecise([])`), -0)).toBe(true);
      expect(Object.is(ev(`Math.sumPrecise([-0])`), -0)).toBe(true);
      expect(Object.is(ev(`Math.sumPrecise([-0, -0])`), -0)).toBe(true);
      expect(Object.is(ev(`Math.sumPrecise([0, -0])`), 0)).toBe(true);
      expect(Object.is(ev(`Math.sumPrecise([1, -1])`), 0)).toBe(true);
      expect(ev(`Math.sumPrecise([Infinity, 1])`)).toBe(Infinity);
      expect(ev(`Math.sumPrecise([-Infinity, 1])`)).toBe(-Infinity);
      expect(ev(`Math.sumPrecise([Infinity, -Infinity])`)).toBeNaN();
      expect(ev(`Math.sumPrecise([NaN, 1])`)).toBeNaN();
      expect(thrown(() => ev(`Math.sumPrecise([1, "2"])`))).toBe("TypeError");
      expect(ev(`Math.sumPrecise(new Set([1, 2, 3]))`)).toBe(6);
    });
    test("the sum is exact, then rounded once", () => {
      expect(sum([0.1, 0.2, 0.3])).toBe(0.6);
      expect(sum([1e20, 0.1, -1e20])).toBe(0.1);
      expect(sum([2 ** 53, 1, 1])).toBe(2 ** 53 + 2);
      expect(sum([2 ** 53, 1])).toBe(2 ** 53); // a tie goes to even
      expect(sum([2 ** 53, 1, 2 ** -60])).toBe(2 ** 53 + 2); // not a tie any more
      expect(sum([5e-324, 5e-324])).toBe(1e-323);
    });
    test("an overflow on the way is not an overflow of the sum", () => {
      expect(sum([1.7976931348623157e308, 1.7976931348623157e308, -1.7976931348623157e308])).toBe(1.7976931348623157e308);
      expect(sum([1.7976931348623157e308, 1.7976931348623157e308])).toBe(Infinity);
    });
    test("agrees with the engine's own where it has one", () => {
      const native = (Math as any).sumPrecise;
      if (typeof native !== "function") return;
      let seed = 12345;
      const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
      for (let n = 0; n < 300; n++) {
        const xs = Array.from({ length: 1 + (n % 40) }, () => rnd() * 10 ** Math.floor(rnd() * 12));
        expect(sum(xs), JSON.stringify(xs)).toBe(native(xs));
      }
    });
  });

  describe("Uint8Array base64 and hex", () => {
    const toBase64 = (bytes: number[], options = ""): string =>
      ev(`new Uint8Array(${JSON.stringify(bytes)}).toBase64(${options})`);
    const fromBase64 = (s: string, options = ""): number[] => [...ev(`Uint8Array.fromBase64(${JSON.stringify(s)}${options})`)];

    test("encodes like Buffer, with either alphabet and with or without padding", () => {
      for (let n = 0; n < 24; n++) {
        const bytes = Array.from({ length: n }, (_, i) => (i * 37 + n * 11 + 250) & 255);
        const buf = Buffer.from(bytes);
        expect(toBase64(bytes)).toBe(buf.toString("base64"));
        expect(toBase64(bytes, `{ alphabet: "base64url" }`)).toBe(buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_"));
        expect(toBase64(bytes, `{ omitPadding: true }`)).toBe(buf.toString("base64").replace(/=+$/, ""));
      }
      expect(toBase64([251, 255, 254])).toBe("+//+");
      expect(toBase64([251, 255, 254], `{ alphabet: "base64url" }`)).toBe("-__-");
    });
    test("decodes what it encodes", () => {
      for (let n = 0; n < 24; n++) {
        const bytes = Array.from({ length: n }, (_, i) => (i * 91 + n * 7 + 3) & 255);
        const text = Buffer.from(bytes).toString("base64");
        expect(fromBase64(text)).toEqual(bytes);
        expect(fromBase64(text.replace(/=+$/, ""))).toEqual(bytes);
        expect(fromBase64(Buffer.from(bytes).toString("base64url"), `, { alphabet: "base64url" }`)).toEqual(bytes);
      }
      expect(fromBase64("TW Fu\n")).toEqual([77, 97, 110]); // white space is skipped
    });
    test("the last chunk", () => {
      expect(fromBase64("TQ", `, { lastChunkHandling: "loose" }`)).toEqual([77]);
      expect(thrown(() => fromBase64("TQ", `, { lastChunkHandling: "strict" }`))).toBe("SyntaxError");
      expect(fromBase64("TQ==", `, { lastChunkHandling: "strict" }`)).toEqual([77]);
      expect(thrown(() => fromBase64("TR==", `, { lastChunkHandling: "strict" }`))).toBe("SyntaxError"); // non-zero padding bits
      expect(fromBase64("TR==")).toEqual([77]);
      expect(fromBase64("TWFuTQ", `, { lastChunkHandling: "stop-before-partial" }`)).toEqual([77, 97, 110]);
      expect(thrown(() => fromBase64("TWFuT"))).toBe("SyntaxError"); // a single symbol is not a chunk
    });
    test("what it refuses", () => {
      for (const bad of ["T===", "TQ=", "TQ=x", "=TQ=", "T$Q=", "TQ==TQ=="]) {
        expect(thrown(() => fromBase64(bad)), bad).toBe("SyntaxError");
      }
      expect(thrown(() => fromBase64("-_", ""))).toBe("SyntaxError"); // base64url symbols in the base64 alphabet
      expect(thrown(() => ev(`Uint8Array.fromBase64(1)`))).toBe("TypeError");
      expect(thrown(() => ev(`Uint8Array.fromBase64("", { alphabet: "x" })`))).toBe("TypeError");
      expect(thrown(() => ev(`Uint8Array.fromBase64("", { lastChunkHandling: "x" })`))).toBe("TypeError");
      expect(thrown(() => ev(`Uint8Array.prototype.toBase64.call([1])`))).toBe("TypeError");
    });
    test("toHex", () => {
      expect(ev(`new Uint8Array([0, 1, 15, 16, 255]).toHex()`)).toBe("00010f10ff");
      expect(ev(`new Uint8Array(0).toHex()`)).toBe("");
      expect(thrown(() => ev(`Uint8Array.prototype.toHex.call([1])`))).toBe("TypeError");
    });
  });
});

/**
 * Iterator and its helpers: each program runs in the stripped realm (the polyfills) and in this realm (the engine's own),
 * and must answer the same, `log` included (it records what the source was asked: next, return).
 */
describe("Iterator and its helpers (a realm without them)", () => {
  const SOURCE = `
    class Src extends Iterator {
      constructor(n, log) { super(); this.n = n; this.i = 0; this.log = log; }
      next() { this.log.push("next"); return this.i < this.n ? { value: this.i++, done: false } : { value: undefined, done: true }; }
      return() { this.log.push("return"); return {}; }
    }
    const attempt = (fn) => { try { return fn(); } catch (e) { return e.name; } };`;
  const evs = (code: string): any => ev(`${SOURCE} ${code}`); // (the classes and `attempt` are block-scoped to one ev)
  const mine = (body: string): unknown => JSON.parse(ev(`${SOURCE} JSON.stringify((() => { const log = []; ${body} })())`));
  const engines = (body: string): unknown =>
    JSON.parse((0, eval)(`(() => { ${SOURCE} return JSON.stringify((() => { const log = []; ${body} })()); })()`));
  const same = (body: string): unknown => {
    const polyfilled = mine(body);
    expect(polyfilled, body).toEqual(engines(body));
    return polyfilled;
  };

  test("the global is an abstract class, and its prototype is the one the built-in iterators inherit from", () => {
    expect(ev(`typeof Iterator`)).toBe("function");
    expect(thrown(() => ev(`new Iterator()`))).toBe("TypeError");
    expect(thrown(() => ev(`Iterator()`))).toBe("TypeError");
    expect(ev(`new (class extends Iterator {})() instanceof Iterator`)).toBe(true);
    expect(ev(`new Map().values() instanceof Iterator && [].values() instanceof Iterator && new Set().keys() instanceof Iterator`)).toBe(true);
    expect(ev(`Object.getPrototypeOf(Object.getPrototypeOf([].values())) === Iterator.prototype`)).toBe(true);
    const d = ev(`Object.getOwnPropertyDescriptor(Iterator, "prototype")`);
    expect([d.writable, d.enumerable, d.configurable]).toEqual([false, false, false]);
  });

  test("what pdf.js does as its file is evaluated lands on the real iterators", () => {
    // (the same statement as in build/pdf.mjs and build/pdf.worker.mjs of 6.5.438)
    expect(
      ev(`if (typeof Iterator.prototype.join !== "function") {
            Iterator.prototype.join = function (separator) { return [...this].join(separator); };
          }
          [new Map([[1, "a"], [2, "b"]]).values().join("-"), [1, 2, 3].values().join(","), new Set(["x"]).keys().join("")]`),
    ).toEqual(["a-b", "1,2,3", "x"]);
  });

  test("the calls pdf.js 6.5.438 makes on a Map's or a Set's iterators", () => {
    // pdf.js: `BasePdfManager.#handlers.values().find(h => !h.destroyed)`, `fieldObjects.allFields.values().some(...)`,
    // `this.#storage.values().some(...)`, `this._rangeReaders.keys().find(...)`,
    // `this.#textLayerSet.keys().filter(textLayer => textLayer.isConnected).toArray()`
    expect(ev(`new Map([[1, { destroyed: true }], [2, { destroyed: false }]]).values().find((h) => !h.destroyed)`)).toEqual({ destroyed: false });
    expect(ev(`new Map([["a", [{ actions: null }]], ["b", [{ actions: {} }]]]).values().some((f) => f.some((o) => o.actions !== null))`)).toBe(true);
    expect(ev(`new Set([1, 2, 3]).keys().filter((x) => x % 2).toArray()`)).toEqual([1, 3]);
    expect(ev(`new Map([[5, 1], [6, 2]]).keys().find((k) => k === 6)`)).toBe(6);
  });

  test("map, filter, take, drop and flatMap are lazy and answer as the engine's own", () => {
    expect(same(`const out = new Src(10, log).map((x) => x * 2).filter((x) => x % 4 === 0).take(3).toArray(); return [out, log];`)).toEqual([
      [0, 4, 8],
      ["next", "next", "next", "next", "next", "return"], // (the fourth next() of toArray finds take(3) used up)
    ]);
    same(`const h = new Src(5, log).map((x) => x); return [log.length, h.next(), log.length];`); // nothing is read until the first next()
    same(`return [new Src(6, log).drop(2).take(2).toArray(), log];`);
    same(`return [new Src(3, log).drop(10).toArray(), log];`);
    same(`return [new Src(4, log).flatMap((x) => [x, x + 10]).toArray(), log];`);
    same(`return [new Src(3, log).flatMap((x) => new Src(x, []).map((y) => y + 1)).toArray(), log];`);
    same(`return [new Src(3, log).map((x, i) => [x, i]).toArray(), log];`); // the index is the second argument
    same(`return [new Src(3, log).filter((x, i) => i !== 1).toArray(), log];`);
    same(`return [new Src(9, log).take(Infinity).toArray().length, log.length];`);
    same(`return [new Src(9, log).take(0).toArray(), log];`); // take(0) closes the source without reading it
    same(`const h = new Src(9, log).map((x) => x); h.next(); const r = h.return(); return [r, h.next(), log];`); // return() closes
    same(`const h = new Src(9, log).map((x) => x); const r = h.return(); return [r, log];`); // ... also before the first next()
    same(`const h = new Src(9, log).flatMap((x) => new Src(5, log)); h.next(); h.return(); return log;`); // the inner one first
  });

  test("the source is closed when a helper ends early, and when a callback throws", () => {
    expect(same(`return [new Src(9, log).some((x) => x === 2), log];`)).toEqual([true, ["next", "next", "next", "return"]]);
    same(`return [new Src(3, log).some((x) => x === 9), log];`); // exhausted: not closed
    same(`return [new Src(9, log).every((x) => x < 2), log];`);
    same(`return [new Src(3, log).every((x) => x < 9), log];`);
    expect(same(`return [new Src(9, log).find((x) => x === 4), log.length, log[log.length - 1]];`)).toEqual([4, 6, "return"]);
    same(`return [new Src(3, log).find((x) => x === 9), log];`);
    same(`return [attempt(() => new Src(9, log).map(() => { throw new RangeError("x"); }).next()), log];`);
    same(`return [attempt(() => new Src(9, log).filter(() => { throw new RangeError("x"); }).next()), log];`);
    same(`return [attempt(() => new Src(9, log).some(() => { throw new RangeError("x"); })), log];`);
    same(`return [attempt(() => new Src(9, log).forEach(() => { throw new RangeError("x"); })), log];`);
    same(`return [attempt(() => new Src(9, log).reduce(() => { throw new RangeError("x"); }, 0)), log];`);
    same(`return [attempt(() => new Src(9, log).flatMap(() => 1).next()), log];`); // not iterable: TypeError, closed
    same(`return [attempt(() => new Src(9, log).flatMap(() => "ab").next()), log];`); // a string is refused
    same(`const s = new Src(9, log); s.return = () => { throw new RangeError("from return"); }; return [attempt(() => s.some((x) => x === 1)), log];`);
    same(`const s = new Src(9, log); s.return = () => 1; return [attempt(() => s.some((x) => x === 1)), log];`); // return must answer an object
  });

  test("toArray, forEach and reduce", () => {
    same(`return [new Src(4, log).toArray(), log];`);
    same(`const seen = []; const r = new Src(3, log).forEach((x, i) => seen.push([x, i])); return [r === undefined, seen, log];`);
    expect(same(`return [new Src(4, log).reduce((a, x) => a + x), log];`)).toEqual([6, ["next", "next", "next", "next", "next"]]);
    same(`return [new Src(4, log).reduce((a, x, i) => a + x * i, 10), log];`);
    same(`return [attempt(() => new Src(0, log).reduce((a, x) => a + x)), log];`);
    expect(evs(`new Src(0, []).reduce((a, x) => a + x, "start")`)).toBe("start");
  });

  test("what it refuses", () => {
    for (const [call, error] of [
      [`[].values().map(1)`, "TypeError"],
      [`[].values().filter()`, "TypeError"],
      [`[].values().some("x")`, "TypeError"],
      [`[].values().reduce(1)`, "TypeError"],
      [`[].values().take(-1)`, "RangeError"],
      [`[].values().take(NaN)`, "RangeError"],
      [`[].values().take()`, "RangeError"],
      [`[].values().drop(-1)`, "RangeError"],
      [`Iterator.prototype.map.call(1, (x) => x)`, "TypeError"],
      [`Iterator.prototype.toArray.call(null)`, "TypeError"],
      [`Iterator.from(1)`, "TypeError"],
      [`Iterator.from(null)`, "TypeError"],
    ] as const) {
      expect(thrown(() => ev(call)), call).toBe(error);
    }
    // a helper is not reentrant
    expect(evs(`let h; h = [1, 2].values().map(() => attempt(() => h.next())); h.next().value`)).toBe("TypeError");
    expect(thrown(() => ev(`[].values().map((x) => x).next.call({})`))).toBe("TypeError");
    expect(ev(`Object.prototype.toString.call([].values().map((x) => x))`)).toBe("[object Iterator Helper]");
  });

  test("Iterator.from", () => {
    expect(ev(`Iterator.from([1, 2, 3]).map((x) => x + 1).toArray()`)).toEqual([2, 3, 4]);
    expect(ev(`Iterator.from("ab").toArray()`)).toEqual(["a", "b"]);
    expect(ev(`const own = [1].values(); Iterator.from(own) === own`)).toBe(true); // already an Iterator: itself
    // an object with only next() is wrapped, and the wrapper closes it through return()
    expect(
      ev(`const log = []; let i = 0;
          const it = Iterator.from({ next() { return i < 3 ? { value: i++, done: false } : { done: true }; }, return() { log.push("return"); return {}; } });
          [it instanceof Iterator, it.take(1).toArray(), log]`),
    ).toEqual([true, [0], ["return"]]);
    expect(ev(`Iterator.from({ next() { return { done: true }; } }).return()`)).toEqual({ value: undefined, done: true });
  });
});

describe("a browser that has them", () => {
  test("nothing is replaced and nothing is needed", () => {
    const ctx = realm(false);
    const names = [
      "Promise.try",
      "Promise.withResolvers",
      "Math.sumPrecise",
      "Uint8Array.fromBase64",
      "Uint8Array.prototype.toBase64",
      "Uint8Array.prototype.toHex",
      "Map.prototype.getOrInsertComputed",
      "WeakMap.prototype.getOrInsertComputed",
      "Iterator",
      "Iterator.from",
      "Iterator.prototype.map",
      "Iterator.prototype.some",
      "Iterator.prototype.toArray",
    ];
    const before = names.map((n) => runInContext(n, ctx));
    install(ctx);
    const after = names.map((n) => runInContext(n, ctx));
    // (whatever this engine has is untouched; whatever it lacks was added, and then it is the same function twice)
    names.forEach((n, i) => {
      if (typeof before[i] === "function") expect(after[i], n).toBe(before[i]);
    });
    install(ctx); // a second install changes nothing
    names.forEach((n, i) => expect(runInContext(n, ctx), n).toBe(after[i]));
  });

  test("pdfPolyfillsNeeded says whether this realm lacks one", () => {
    expect(typeof pdfPolyfillsNeeded()).toBe("boolean");
  });
});

describe("pdfPolyfillsNeeded", () => {
  // the check is run in a realm of its own, from its source text, as the polyfills are
  const needed = (ctx: any): boolean => runInContext(`(${pdfPolyfillsNeeded.toString()})()`, ctx);
  /** A realm that has every built-in (the polyfills installed on a stripped one), then without `remove` */
  const without = (remove: string): any => {
    const ctx = realm(true);
    install(ctx);
    runInContext(remove, ctx);
    return ctx;
  };
  const IteratorPrototype = "Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()))";

  test("a realm that has every one needs nothing", () => {
    const ctx = realm(true);
    expect(needed(ctx)).toBe(true); // (stripped: the check sees what is missing)
    install(ctx);
    expect(needed(ctx)).toBe(false);
  });

  // one removed at a time: each check in the function must catch its own, so dropping one makes its case fail
  test.each([
    ["Promise.try", "delete Promise.try"],
    ["Promise.withResolvers", "delete Promise.withResolvers"],
    ["the global Iterator", "delete globalThis.Iterator"],
    ["Iterator.prototype.toArray", `delete ${IteratorPrototype}.toArray`],
    ["Blob.prototype.bytes", "Object.defineProperty(Blob.prototype, 'bytes', { value: undefined, configurable: true })"],
    ["Response.prototype.bytes", "Object.defineProperty(Response.prototype, 'bytes', { value: undefined, configurable: true })"],
    ["URL.parse", "Object.defineProperty(URL, 'parse', { value: undefined, configurable: true })"],
    ["Map.prototype.getOrInsertComputed", "delete Map.prototype.getOrInsertComputed"],
    ["WeakMap.prototype.getOrInsertComputed", "delete WeakMap.prototype.getOrInsertComputed"],
    ["Math.sumPrecise", "delete Math.sumPrecise"],
    ["Uint8Array.fromBase64", "delete Uint8Array.fromBase64"],
    ["Uint8Array.prototype.toBase64", "delete Uint8Array.prototype.toBase64"],
    ["Uint8Array.prototype.toHex", "delete Uint8Array.prototype.toHex"],
    [
      "ReadableStream async iteration",
      "Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, { value: undefined, configurable: true })",
    ],
  ])("it is true when only %s is missing", (_name, remove) => {
    expect(needed(without(remove))).toBe(true);
  });
});
