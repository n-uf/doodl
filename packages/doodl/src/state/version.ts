import type { BaseShape, SerializedDocument, SerializedPage } from "../contracts";

/** The version `serializeState` writes. */
export const STATE_VERSION = 2;

const FORMAT = "doodl.state";

/** A shape of a file, with what it was there. (Internal.) */
export interface Entry {
  /** Its place in the file's list. */
  readonly index: number;
  readonly raw: unknown;
  /** Not checked yet. */
  readonly shape: unknown;
}

/** Whether it is an object with fields, and no list. (Internal.) */
export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The one place that makes a saved document, so all of them have their fields in one order. (Internal.) */
export const createState = <TShape extends BaseShape>(pages: readonly SerializedPage<TShape>[], metadata: unknown): SerializedDocument<TShape> => ({
  format: FORMAT,
  version: STATE_VERSION,
  pages,
  ...(isRecord(metadata) && { metadata }),
});

/**
 * The version of a saved document, 1 for one that does not say. Throws when it is none, or was made by
 * a doodl that is newer than what `newest` stands for: its shapes may have fields this one would lose.
 * (Internal.)
 */
export function readVersion(input: unknown, newest: number): number {
  if (!isRecord(input)) throw new Error("doodl: not a saved drawing");
  const { format = FORMAT, version = 1, shapeVersion = 1 } = input;
  if (format !== FORMAT) throw new Error(`doodl: not a saved drawing, its format is ${JSON.stringify(format)}`);
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new Error(`doodl: a saved drawing has no version ${JSON.stringify(version)}`);
  }
  // (`shapeVersion` is a field of version 1, and was always 1)
  if (version > newest || (version === 1 && shapeVersion !== 1)) {
    throw new Error(`doodl: the drawing was saved by a newer version (${version === 1 ? `shapes ${JSON.stringify(shapeVersion)}` : version})`);
  }
  return version;
}
