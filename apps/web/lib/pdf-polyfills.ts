/* eslint-disable @typescript-eslint/no-explicit-any -- these patch built-ins the TypeScript lib does not know yet */
/**
 * Polyfills for the newer built-ins pdf.js 6.5.438 calls without a guard, so a PDF opens on older Safari (iOS 17.5
 * lacks all but `Promise.withResolvers`). Safari versions that first have each, from MDN's browser-compat-data
 * (8.1.13, 2026-12-12; the pdf.js 6.5.438 files `build/pdf.mjs` and `build/pdf.worker.mjs` read for the calls):
 * `Promise.withResolvers` 17.4, the global `Iterator` 18.4, `URL.parse` 18.0, `Response.prototype.bytes` 18.0,
 * `Promise.try` and `Uint8Array.prototype.toHex` 18.2, `Map` / `WeakMap` `getOrInsert` / `getOrInsertComputed` and
 * `Math.sumPrecise` 26.2. So without
 * these a PDF needs Safari 26.2.
 *
 * `Iterator` is the one that cannot wait for first use: both files read `Iterator.prototype` (to add `join`) while
 * they are EVALUATED, so without the global they throw a ReferenceError as they load, in the page and in the worker.
 * The polyfills therefore have to run before the file is evaluated, in the page (pdf-polyfills-install.ts is the
 * first import of every module that reaches pdf.js: pdf-doc.tsx and demo-pdf.tsx) and in the worker (its script
 * starts with them, see pdf-runtime.ts). Here `Iterator.prototype` is the prototype every built-in iterator already
 * inherits from, so what pdf.js adds to it lands on the real iterators.
 *
 * The iterator helpers pdf.js calls are `some`, `find`, `filter` and `toArray` on a Map's or Set's `values()` /
 * `keys()` (form fields: `AnnotationStorage.remove`, `hasJSActions`, saving; the annotation editor's text layers;
 * a custom range transport; XFA forms; `getHandler` of the ICC colour spaces) and `join` (pdf.js adds that itself).
 * A run of the studio in Chrome with every helper wrapped (open the four samples, find, select, highlight, scroll
 * the 120-page one, zoom, the site demo, a broken file) reached none of them, in the page or in the worker. They are
 * defined all the same (all of ES2025's: map, filter, take, drop, flatMap, reduce, toArray, forEach, some, every,
 * find, and `Iterator.from`), lazy and closing the source where the standard does for what pdf.js does with them,
 * so a PDF with a form or an ICC profile cannot stop on an old Safari. They are not the standard to the letter. Known
 * differences: a bad argument (a callback that is not a function, a bad limit) throws without closing the source,
 * where the standard closes it; a `value` getter that throws on a step's result closes the source, which the standard does
 * not; `take(1n)` takes one, where the standard's ToNumber throws a TypeError for a BigInt. Not defined: `Iterator.prototype.constructor` and `@@toStringTag` (the
 * standard's accessors), the newer helpers (`concat`, `zip`, `chunks`, ...), which pdf.js does not call.
 *
 * Each built-in was also tried missing on its own (2026-12-12, headless Chrome 158, a plain page with pdf.js 6.5.438
 * and the four sample PDFs; deleted by hand in the page and in the worker before any script; render, text layer,
 * annotations, last page): without `Promise.try`, `Promise.withResolvers`, the global `Iterator`,
 * `Uint8Array.prototype.toHex` (the worker calls `hashOriginal.toHex()` for the fingerprint of EVERY document) or
 * `Map` / `WeakMap` `getOrInsertComputed` no PDF opens; without `Math.sumPrecise` it opens, with a console warning
 * where pdf.js rebuilds a font. The PDFs still open without `URL.parse`, `Response.prototype.bytes`,
 * `Blob.prototype.bytes`, `Uint8Array.fromBase64` / `toBase64`, `ReadableStream` `values` / async iterator or the
 * iterator helpers (global kept). Those are kept all the same (5.7.284 called some of them, 6.5.438 calls them for
 * links, CMaps, fonts and wasm, compressed streams, the signature editor, XFA and the CSS font rule, and nothing is
 * lost by having them).
 *
 * Tried (2026-12-12, headless Chrome 158, the production build): with all of these deleted by hand in the page and
 * in the worker, before any script, the four samples and the site demo open, render, read text, find and highlight,
 * and a broken file shows the studio's error. The same run on a build whose `installPdfPolyfills` does nothing stops
 * at "ReferenceError: Iterator is not defined" as the page loads. Not tried on a Safari: iOS 17.5 was a real device
 * for 5.7.284 only; 17.0-17.3 also lack `Promise.withResolvers`, which is covered.
 * (`Float16Array` and `ImageDecoder` are checked by pdf.js itself.)
 *
 * Each one is installed only where the browser has no function of that name, so a native implementation is never
 * replaced. `installPdfPolyfills` uses nothing outside its own body: the worker (a separate global) gets it as source
 * text (`installPdfPolyfills.toString()`), see pdf-runtime.ts.
 */

/** True when some built-in pdf.js needs is missing here (the check is cheap; the worker is built only when it is). */
export function pdfPolyfillsNeeded(): boolean {
  const g = globalThis as unknown as Record<string, any>;
  return (
    typeof g.Promise?.try !== "function" ||
    typeof g.Promise?.withResolvers !== "function" ||
    typeof g.Iterator !== "function" ||
    typeof g.Iterator.prototype?.toArray !== "function" ||
    (typeof g.Blob === "function" && typeof g.Blob.prototype.bytes !== "function") ||
    (typeof g.Response === "function" && typeof g.Response.prototype.bytes !== "function") ||
    typeof g.URL?.parse !== "function" ||
    typeof g.Map?.prototype?.getOrInsertComputed !== "function" ||
    typeof g.WeakMap?.prototype?.getOrInsertComputed !== "function" ||
    typeof g.Math?.sumPrecise !== "function" ||
    typeof g.Uint8Array?.fromBase64 !== "function" ||
    typeof g.Uint8Array?.prototype?.toBase64 !== "function" ||
    typeof g.Uint8Array?.prototype?.toHex !== "function" ||
    (typeof g.ReadableStream === "function" && typeof g.ReadableStream.prototype[Symbol.asyncIterator] !== "function")
  );
}

/** Install every missing built-in on `globalThis` (the window or the worker scope). Self-contained: see above. */
export function installPdfPolyfills(): void {
  const g = globalThis as unknown as Record<string, any>;

  const define = (target: any, name: string | symbol, value: unknown): void => {
    if (typeof target[name] === "function") return;
    Object.defineProperty(target, name, { value, writable: true, enumerable: false, configurable: true });
  };

  // ---- Promise.try (ES2025) ------------------------------------------------------------------------------------
  define(g.Promise, "try", {
    try(this: any, callback: (...args: unknown[]) => unknown, ...args: unknown[]) {
      if ((typeof this !== "object" && typeof this !== "function") || this === null) {
        throw new TypeError("Promise.try called on a non-object");
      }
      const C = this as new (executor: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => void) => unknown;
      return new C((resolve, reject) => {
        try {
          resolve(callback(...args));
        } catch (e) {
          reject(e);
        }
      });
    },
  }.try);

  // ---- Promise.withResolvers (Safari 17.4; pdf.js uses it in class fields throughout) -------------------------------
  define(g.Promise, "withResolvers", {
    withResolvers(this: any) {
      if ((typeof this !== "object" && typeof this !== "function") || this === null) {
        throw new TypeError("Promise.withResolvers called on a non-object");
      }
      const out: { promise?: unknown; resolve?: unknown; reject?: unknown } = {};
      out.promise = new this((resolve: unknown, reject: unknown) => {
        out.resolve = resolve;
        out.reject = reject;
      });
      return out;
    },
  }.withResolvers);

  // ---- Blob / Response bytes() (Safari 18: the worker reads fetched data with it) --------------------------------------
  for (const Ctor of [g.Blob, g.Response]) {
    if (typeof Ctor !== "function") continue;
    define(Ctor.prototype, "bytes", {
      bytes(this: any) {
        return this.arrayBuffer().then((buffer: ArrayBuffer) => new g.Uint8Array(buffer));
      },
    }.bytes);
  }

  // ---- URL.parse (a URL, or null where `new URL` would throw) ------------------------------------------------------
  define(g.URL, "parse", {
    parse(url: unknown, ...rest: unknown[]) {
      const base = rest[0]; // (rest, so that `length` is 1 as the native one's)
      try {
        return base === undefined ? new g.URL(url) : new g.URL(url, base);
      } catch {
        return null;
      }
    },
  }.parse);

  // ---- Map / WeakMap getOrInsert, getOrInsertComputed -----------------------------------------------------------------
  for (const Ctor of [g.Map, g.WeakMap]) {
    const weak = Ctor === g.WeakMap;
    const proto = Ctor.prototype;
    const has = proto.has;
    const get = proto.get;
    const set = proto.set;
    define(proto, "getOrInsert", {
      getOrInsert(this: any, key: unknown, value: unknown) {
        if (key === 0) key = 0; // (-0 is stored as +0)
        if (has.call(this, key)) return get.call(this, key);
        set.call(this, key, value);
        return value;
      },
    }.getOrInsert);
    define(proto, "getOrInsertComputed", {
      getOrInsertComputed(this: any, key: unknown, callback: (key: unknown) => unknown) {
        if (typeof callback !== "function") throw new TypeError("callback is not a function");
        // (a WeakMap key must be an object or a symbol: refused before the callback runs, as the spec does)
        if (weak && !((typeof key === "object" && key !== null) || typeof key === "function" || typeof key === "symbol")) {
          throw new TypeError("Invalid value used as weak map key");
        }
        if (key === 0) key = 0; // (-0 is stored as +0, and the callback gets +0)
        if (has.call(this, key)) return get.call(this, key);
        const value = callback(key);
        set.call(this, key, value); // set again: the callback may have added the key itself
        return value;
      },
    }.getOrInsertComputed);
  }

  // ---- Math.sumPrecise (the exact sum, rounded once; Shewchuk's partial sums as in Python's math.fsum) ---------------
  define(g.Math, "sumPrecise", {
    sumPrecise(items: Iterable<unknown>) {
      let nan = false;
      let posInf = false;
      let negInf = false;
      let onlyMinusZero = true; // an empty list, or only -0, sums to -0
      const finite: number[] = [];
      for (const x of items) {
        if (typeof x !== "number") throw new TypeError("Math.sumPrecise: every value must be a number");
        if (x !== x) nan = true;
        else if (x === Infinity) posInf = true;
        else if (x === -Infinity) negInf = true;
        else finite.push(x);
        if (!(x === 0 && 1 / x === -Infinity)) onlyMinusZero = false;
      }
      if (nan || (posInf && negInf)) return NaN;
      if (posInf) return Infinity;
      if (negInf) return -Infinity;
      if (onlyMinusZero) return -0;

      // One pass of exact partial sums; `scale` brings the terms into range when a partial sum would overflow.
      const run = (scale: number): number => {
        const partials: number[] = [];
        for (let x of finite) {
          x *= scale;
          let i = 0;
          for (let y of partials) {
            if (Math.abs(x) < Math.abs(y)) {
              const t = x;
              x = y;
              y = t;
            }
            const hi = x + y;
            if (hi === Infinity || hi === -Infinity) return NaN; // overflow: the caller scales and runs again
            const lo = y - (hi - x);
            if (lo !== 0) partials[i++] = lo;
            x = hi;
          }
          partials.length = i;
          partials.push(x);
        }
        let n = partials.length;
        let hi = 0;
        if (n > 0) {
          hi = partials[--n];
          let lo = 0;
          while (n > 0) {
            const x = hi;
            const y = partials[--n];
            hi = x + y;
            lo = y - (hi - x);
            if (lo !== 0) break;
          }
          // round half to even: a remainder of exactly half an ulp decides by the next partial's sign
          if (n > 0 && ((lo < 0 && partials[n - 1] < 0) || (lo > 0 && partials[n - 1] > 0))) {
            const y = lo * 2;
            const x = hi + y;
            if (y === x - hi) hi = x;
          }
        }
        return hi;
      };
      let sum = run(1);
      if (sum !== sum) sum = run(2 ** -64) * 2 ** 64; // overflowed on the way: sum scaled down, then back up
      return sum === 0 ? 0 : sum;
    },
  }.sumPrecise);

  // ---- Uint8Array base64 and hex -------------------------------------------------------------------------------------
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  const alphabetOf = (options: any): string => {
    const name = options === undefined ? undefined : options.alphabet;
    if (name === undefined || name === "base64") return B64;
    if (name === "base64url") return B64URL;
    throw new TypeError('alphabet must be "base64" or "base64url"');
  };

  define(g.Uint8Array, "fromBase64", {
    fromBase64(input: unknown, ...rest: any[]) {
      const options = rest[0];
      if (typeof input !== "string") throw new TypeError("fromBase64: the input must be a string");
      if (options !== undefined && (typeof options !== "object" || options === null)) {
        throw new TypeError("fromBase64: options must be an object");
      }
      const alphabet = alphabetOf(options);
      const last = options === undefined || options.lastChunkHandling === undefined ? "loose" : options.lastChunkHandling;
      if (last !== "loose" && last !== "strict" && last !== "stop-before-partial") {
        throw new TypeError("fromBase64: invalid lastChunkHandling");
      }
      const bytes: number[] = [];
      let chunk: number[] = [];
      let i = 0;
      const n = input.length;
      const flush = (): void => {
        // a chunk of 4 symbols: 3 bytes
        bytes.push((chunk[0] << 2) | (chunk[1] >> 4), ((chunk[1] & 15) << 4) | (chunk[2] >> 2), ((chunk[2] & 3) << 6) | chunk[3]);
        chunk = [];
      };
      for (; i < n; i++) {
        const c = input[i];
        if (c === " " || c === "\t" || c === "\n" || c === "\f" || c === "\r") continue;
        if (c === "=") break;
        const v = alphabet.indexOf(c);
        if (v < 0) throw new SyntaxError("fromBase64: invalid character");
        chunk.push(v);
        if (chunk.length === 4) flush();
      }
      if (chunk.length === 0 && i >= n) return new g.Uint8Array(bytes);
      if (i < n) {
        // padding: only after 2 or 3 symbols, then nothing but the rest of the padding and white space
        if (chunk.length < 2) throw new SyntaxError("fromBase64: misplaced padding");
        let pads = 0;
        for (; i < n; i++) {
          const c = input[i];
          if (c === " " || c === "\t" || c === "\n" || c === "\f" || c === "\r") continue;
          if (c !== "=") throw new SyntaxError("fromBase64: data after padding");
          pads++;
        }
        if (pads !== 4 - chunk.length) throw new SyntaxError("fromBase64: wrong padding");
      } else if (chunk.length > 0) {
        // a last chunk without padding
        if (last === "stop-before-partial") return new g.Uint8Array(bytes);
        if (last === "strict") throw new SyntaxError("fromBase64: missing padding");
        if (chunk.length === 1) throw new SyntaxError("fromBase64: a single symbol is not a chunk");
      }
      if (chunk.length === 2 || chunk.length === 3) {
        const overflow = chunk.length === 2 ? chunk[1] & 15 : chunk[2] & 3;
        if (overflow !== 0 && last === "strict") throw new SyntaxError("fromBase64: non-zero padding bits");
        bytes.push((chunk[0] << 2) | (chunk[1] >> 4));
        if (chunk.length === 3) bytes.push(((chunk[1] & 15) << 4) | (chunk[2] >> 2));
      }
      return new g.Uint8Array(bytes);
    },
  }.fromBase64);

  define(g.Uint8Array.prototype, "toBase64", {
    toBase64(this: Uint8Array, ...rest: any[]) {
      const options = rest[0];
      if (options !== undefined && (typeof options !== "object" || options === null)) {
        throw new TypeError("toBase64: options must be an object");
      }
      const alphabet = alphabetOf(options);
      const omitPadding = options !== undefined && !!options.omitPadding;
      // (the native getter throws a TypeError on anything that is not a Uint8Array)
      const length = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(g.Uint8Array.prototype), "length")!.get!.call(this);
      let out = "";
      let i = 0;
      for (; i + 2 < length; i += 3) {
        const n = (this[i] << 16) | (this[i + 1] << 8) | this[i + 2];
        out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + alphabet[n & 63];
      }
      if (length - i === 1) {
        const n = this[i] << 16;
        out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + (omitPadding ? "" : "==");
      } else if (length - i === 2) {
        const n = (this[i] << 16) | (this[i + 1] << 8);
        out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + (omitPadding ? "" : "=");
      }
      return out;
    },
  }.toBase64);

  define(g.Uint8Array.prototype, "toHex", {
    toHex(this: Uint8Array) {
      const length = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(g.Uint8Array.prototype), "length")!.get!.call(this);
      let out = "";
      for (let i = 0; i < length; i++) out += (this[i] < 16 ? "0" : "") + this[i].toString(16);
      return out;
    },
  }.toHex);

  // ---- ReadableStream async iteration (`for await (const chunk of stream)`) -----------------------------------------------
  if (typeof g.ReadableStream === "function") {
    const values = {
      values(this: any, ...rest: any[]) {
        const options = rest[0];
        const preventCancel = options !== undefined && options !== null && !!options.preventCancel;
        const reader = this.getReader(); // (throws a TypeError for a locked stream or for something that is not a stream)
        let finished = false;
        const iterator = {
          next(): Promise<unknown> {
            if (finished) return Promise.resolve({ value: undefined, done: true });
            return reader.read().then(
              (result: { value: unknown; done: boolean }) => {
                if (result.done) {
                  finished = true;
                  reader.releaseLock();
                  return { value: undefined, done: true };
                }
                return { value: result.value, done: false };
              },
              (error: unknown) => {
                finished = true;
                reader.releaseLock();
                throw error;
              },
            );
          },
          return(value?: unknown): Promise<unknown> {
            if (finished) return Promise.resolve({ value, done: true });
            finished = true;
            if (!preventCancel) {
              const cancelled = reader.cancel(value);
              reader.releaseLock();
              return cancelled.then(() => ({ value, done: true }));
            }
            reader.releaseLock();
            return Promise.resolve({ value, done: true });
          },
          [Symbol.asyncIterator]() {
            return this;
          },
        };
        return iterator;
      },
    }.values;
    define(g.ReadableStream.prototype, "values", values);
    define(g.ReadableStream.prototype, Symbol.asyncIterator, g.ReadableStream.prototype.values);
  }

  // ---- Iterator and its helpers (ES2025, Safari 18.4) -------------------------------------------------------------------
  // pdf.js 6 reads `Iterator.prototype` while its file is evaluated (it adds `join` there), and calls the helpers
  // `some`, `find`, `filter` and `toArray` on the iterators of a Map or Set. `Iterator.prototype` is the one every
  // built-in iterator already inherits from (found through an array iterator), so what pdf.js adds to it and what is
  // defined here reaches the real iterators. The helpers follow the proposal: lazy (map, filter, take, drop, flatMap),
  // one `next` read when the helper is made, and the source closed (`return`) when a helper stops early or a callback throws.
  {
    const IteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
    const isObject = (v: unknown): boolean => (typeof v === "object" && v !== null) || typeof v === "function";
    const thisObject = (v: unknown, name: string): any => {
      if (!isObject(v)) throw new TypeError(`Iterator.prototype.${name} called on a non-object`);
      return v;
    };
    const callable = (f: unknown, name: string): void => {
      if (typeof f !== "function") throw new TypeError(`Iterator.prototype.${name}: the callback is not a function`);
    };
    /** `iterator.next()`, which must answer with an object. */
    const stepOf = (rec: { iterator: any; next: any }): any => {
      const r = Reflect.apply(rec.next, rec.iterator, []);
      if (!isObject(r)) throw new TypeError("The iterator result is not an object");
      return r;
    };
    /** Close the source on the way out of a normal completion: its `return` runs, and its error is ours. */
    const closeIterator = (iterator: any): void => {
      const ret = iterator.return;
      if (ret === undefined || ret === null) return;
      if (!isObject(Reflect.apply(ret, iterator, []))) throw new TypeError("The iterator result is not an object");
    };
    /** Close the source while an error is on its way: an error of `return` itself is dropped. */
    const closeQuiet = (iterator: any): void => {
      try {
        closeIterator(iterator);
      } catch {
        /* the first error is the one that counts */
      }
    };
    const flattenable = (value: unknown, allowString: boolean): { iterator: any; next: any } => {
      if (!isObject(value) && !(allowString && typeof value === "string")) throw new TypeError("Not an iterable object");
      const method = (value as any)[Symbol.iterator];
      const iterator = method === undefined || method === null ? value : Reflect.apply(method, value, []);
      if (!isObject(iterator)) throw new TypeError("The iterator is not an object");
      return { iterator, next: (iterator as any).next };
    };

    // the objects the lazy helpers return
    const helperState = new WeakMap<object, any>();
    const HelperPrototype = Object.create(IteratorPrototype);
    Object.defineProperty(HelperPrototype, Symbol.toStringTag, { value: "Iterator Helper", configurable: true });
    const stateOf = (helper: unknown): any => {
      const st = isObject(helper) ? helperState.get(helper as object) : undefined;
      if (!st) throw new TypeError("Not an Iterator Helper");
      return st;
    };
    define(HelperPrototype, "next", {
      next(this: any) {
        const st = stateOf(this);
        if (st.running) throw new TypeError("The Iterator Helper is already running");
        if (st.done) return { value: undefined, done: true };
        st.running = true;
        try {
          const out = st.step(st);
          if (out === undefined) {
            st.done = true;
            return { value: undefined, done: true };
          }
          return { value: out.value, done: false };
        } catch (e) {
          st.done = true;
          throw e;
        } finally {
          st.running = false;
        }
      },
    }.next);
    define(HelperPrototype, "return", {
      return(this: any) {
        const st = stateOf(this);
        if (st.running) throw new TypeError("The Iterator Helper is already running");
        if (st.done) return { value: undefined, done: true };
        st.done = true;
        if (st.inner) {
          try {
            closeIterator(st.inner.iterator);
          } catch (e) {
            closeQuiet(st.rec.iterator);
            throw e;
          }
        }
        closeIterator(st.rec.iterator);
        return { value: undefined, done: true };
      },
    }.return);
    const makeHelper = (rec: { iterator: any; next: any }, step: (st: any) => { value: unknown } | undefined, init: any = {}): object => {
      const helper = Object.create(HelperPrototype);
      helperState.set(helper, { done: false, running: false, counter: 0, inner: null, rec, step, ...init });
      return helper;
    };
    const limitOf = (limit: unknown, name: string): number => {
      const n = Number(limit);
      if (n !== n) throw new RangeError(`Iterator.prototype.${name}: the limit is not a number`);
      const integer = Math.trunc(n);
      if (integer < 0) throw new RangeError(`Iterator.prototype.${name}: the limit is negative`);
      return integer;
    };

    define(IteratorPrototype, "map", {
      map(this: any, mapper: any) {
        const O = thisObject(this, "map");
        callable(mapper, "map");
        const rec = { iterator: O, next: O.next };
        return makeHelper(rec, (st) => {
          const r = stepOf(rec);
          if (r.done) return undefined;
          try {
            return { value: mapper(r.value, st.counter++) };
          } catch (e) {
            closeQuiet(O);
            throw e;
          }
        });
      },
    }.map);

    define(IteratorPrototype, "filter", {
      filter(this: any, predicate: any) {
        const O = thisObject(this, "filter");
        callable(predicate, "filter");
        const rec = { iterator: O, next: O.next };
        return makeHelper(rec, (st) => {
          for (;;) {
            const r = stepOf(rec);
            if (r.done) return undefined;
            const value = r.value;
            let keep;
            try {
              keep = predicate(value, st.counter++);
            } catch (e) {
              closeQuiet(O);
              throw e;
            }
            if (keep) return { value };
          }
        });
      },
    }.filter);

    define(IteratorPrototype, "take", {
      take(this: any, limit: any) {
        const O = thisObject(this, "take");
        const remaining = limitOf(limit, "take");
        const rec = { iterator: O, next: O.next };
        return makeHelper(
          rec,
          (st) => {
            if (st.remaining === 0) {
              closeIterator(O);
              return undefined;
            }
            if (st.remaining !== Infinity) st.remaining--;
            const r = stepOf(rec);
            return r.done ? undefined : { value: r.value };
          },
          { remaining },
        );
      },
    }.take);

    define(IteratorPrototype, "drop", {
      drop(this: any, limit: any) {
        const O = thisObject(this, "drop");
        const remaining = limitOf(limit, "drop");
        const rec = { iterator: O, next: O.next };
        return makeHelper(
          rec,
          (st) => {
            while (st.remaining > 0) {
              if (st.remaining !== Infinity) st.remaining--;
              if (stepOf(rec).done) return undefined;
            }
            const r = stepOf(rec);
            return r.done ? undefined : { value: r.value };
          },
          { remaining },
        );
      },
    }.drop);

    define(IteratorPrototype, "flatMap", {
      flatMap(this: any, mapper: any) {
        const O = thisObject(this, "flatMap");
        callable(mapper, "flatMap");
        const rec = { iterator: O, next: O.next };
        return makeHelper(rec, (st) => {
          for (;;) {
            if (st.inner) {
              let done: boolean;
              let value: unknown;
              try {
                const r = stepOf(st.inner);
                done = !!r.done;
                if (!done) value = r.value;
              } catch (e) {
                closeQuiet(O);
                throw e;
              }
              if (!done) return { value };
              st.inner = null;
              continue;
            }
            const r = stepOf(rec);
            if (r.done) return undefined;
            try {
              st.inner = flattenable(mapper(r.value, st.counter++), false);
            } catch (e) {
              closeQuiet(O);
              throw e;
            }
          }
        });
      },
    }.flatMap);

    define(IteratorPrototype, "reduce", {
      reduce(this: any, reducer: any, ...rest: any[]) {
        const O = thisObject(this, "reduce");
        callable(reducer, "reduce");
        const rec = { iterator: O, next: O.next };
        let accumulator: unknown;
        let counter = 0;
        if (rest.length === 0) {
          const first = stepOf(rec);
          if (first.done) throw new TypeError("Reduce of an empty iterator with no initial value");
          accumulator = first.value;
          counter = 1;
        } else {
          accumulator = rest[0];
        }
        for (;;) {
          const r = stepOf(rec);
          if (r.done) return accumulator;
          try {
            accumulator = reducer(accumulator, r.value, counter++);
          } catch (e) {
            closeQuiet(O);
            throw e;
          }
        }
      },
    }.reduce);

    define(IteratorPrototype, "toArray", {
      toArray(this: any) {
        const O = thisObject(this, "toArray");
        const rec = { iterator: O, next: O.next };
        const items: unknown[] = [];
        for (;;) {
          const r = stepOf(rec);
          if (r.done) return items;
          items.push(r.value);
        }
      },
    }.toArray);

    define(IteratorPrototype, "forEach", {
      forEach(this: any, fn: any) {
        const O = thisObject(this, "forEach");
        callable(fn, "forEach");
        const rec = { iterator: O, next: O.next };
        for (let counter = 0; ; counter++) {
          const r = stepOf(rec);
          if (r.done) return undefined;
          try {
            fn(r.value, counter);
          } catch (e) {
            closeQuiet(O);
            throw e;
          }
        }
      },
    }.forEach);

    // some, every and find stop early: they close the source, then answer
    const early = (name: "some" | "every" | "find") =>
      ({
        [name](this: any, predicate: any) {
          const O = thisObject(this, name);
          callable(predicate, name);
          const rec = { iterator: O, next: O.next };
          for (let counter = 0; ; counter++) {
            const r = stepOf(rec);
            if (r.done) return name === "some" ? false : name === "every" ? true : undefined;
            const value = r.value;
            let result;
            try {
              result = predicate(value, counter);
            } catch (e) {
              closeQuiet(O);
              throw e;
            }
            if (name === "every" ? !result : result) {
              closeIterator(O);
              return name === "some" ? true : name === "every" ? false : value;
            }
          }
        },
      })[name];
    define(IteratorPrototype, "some", early("some"));
    define(IteratorPrototype, "every", early("every"));
    define(IteratorPrototype, "find", early("find"));

    // the global itself (the abstract class: only a subclass can be constructed) and `Iterator.from`
    if (typeof g.Iterator !== "function") {
      const Iterator = function Iterator(this: unknown) {
        if (new.target === undefined || new.target === Iterator) {
          throw new TypeError("Abstract class Iterator not directly constructable");
        }
      } as any;
      Object.defineProperty(Iterator, "prototype", { value: IteratorPrototype, writable: false, enumerable: false, configurable: false });

      const wrapState = new WeakMap<object, { iterator: any; next: any }>();
      const WrapPrototype = Object.create(IteratorPrototype);
      define(WrapPrototype, "next", {
        next(this: any) {
          const rec = wrapState.get(this);
          if (!rec) throw new TypeError("Not a wrapped iterator");
          return Reflect.apply(rec.next, rec.iterator, []);
        },
      }.next);
      define(WrapPrototype, "return", {
        return(this: any) {
          const rec = wrapState.get(this);
          if (!rec) throw new TypeError("Not a wrapped iterator");
          const ret = rec.iterator.return;
          if (ret === undefined || ret === null) return { value: undefined, done: true };
          return Reflect.apply(ret, rec.iterator, []);
        },
      }.return);
      define(Iterator, "from", {
        from(value: unknown) {
          const rec = flattenable(value, true);
          if (rec.iterator instanceof Iterator) return rec.iterator;
          const wrapper = Object.create(WrapPrototype);
          wrapState.set(wrapper, rec);
          return wrapper;
        },
      }.from);
      Object.defineProperty(g, "Iterator", { value: Iterator, writable: true, enumerable: false, configurable: true });
    }
  }
}
