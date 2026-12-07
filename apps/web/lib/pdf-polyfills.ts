/* eslint-disable @typescript-eslint/no-explicit-any -- these patch built-ins the TypeScript lib does not know yet */
/**
 * Polyfills for the newer built-ins pdf.js 5.7 calls without a guard, so a PDF opens on older Safari (iOS 17.5 lacks
 * all but `Promise.withResolvers`). Safari versions that first have each, from MDN's browser-compat-data:
 * `Promise.withResolvers` 17.4, `URL.parse` 18.0, `Blob` / `Response` `bytes` 18.0, `Promise.try` 18.2,
 * `Uint8Array.fromBase64` / `toBase64` / `toHex` 18.2, `Map` / `WeakMap` `getOrInsert` / `getOrInsertComputed` and
 * `Math.sumPrecise` 26.2, and `ReadableStream` `values` / async iterator 27 (pdf.js reads page text and inflated data
 * with `for await`). So without these a PDF
 * needs Safari 27, and the polyfills matter on every Safari 26 too; with them the floor is as low as it has been
 * tried (iOS 17.5; iOS 17.0-17.3 also lack `Promise.withResolvers`, which is covered, but they were not tried).
 * Only the ones pdf.js uses on the paths the studio takes are covered. (`Float16Array` is checked by pdf.js itself and
 * falls back to Float32Array. Not covered: the iterator helpers (`.values().some`, `.keys().find`, Safari 18.4),
 * reached only by form fields (`AnnotationStorage.remove`), which the studio does not use.)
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
}
