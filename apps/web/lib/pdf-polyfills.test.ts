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
       delete WeakMap.prototype.getOrInsert; delete WeakMap.prototype.getOrInsertComputed;`,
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
  runInContext(`(${installPdfPolyfills.toString()})()`, ctx);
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
