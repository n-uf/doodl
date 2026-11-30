/**
 * A 2D context that records every call and every property write, for tests
 * that compare what an effect draws.
 */

export type RecordedCall = [string, ...unknown[]];

export interface RecordingContext {
  ctx: CanvasRenderingContext2D;
  /** Calls and property writes in order; a write is `["set:<name>", value]`. */
  log: RecordedCall[];
}

function round(value: unknown): unknown {
  if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
  if (Array.isArray(value)) return value.map(round);
  return value;
}

export function createRecordingContext(): RecordingContext {
  const log: RecordedCall[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(obj, prop) {
      if (typeof prop === "symbol") return undefined;
      if (prop in obj) return obj[prop];
      if (prop === "getTransform") {
        return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      }
      return (...args: unknown[]) => {
        log.push([prop, ...args.map(round)]);
      };
    },
    set(obj, prop, value) {
      if (typeof prop === "string") {
        log.push([`set:${prop}`, round(value)]);
        obj[prop] = value;
      }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, log };
}

/** Drawing calls only: the log without `save`/`restore` bookkeeping. */
export function drawCalls(log: RecordedCall[]): RecordedCall[] {
  return log.filter(([name]) => name !== "save" && name !== "restore");
}
