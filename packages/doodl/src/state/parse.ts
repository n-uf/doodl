import type { BaseShape, MigrateOptions, ParseStateResult, Schema, ValidateShapesResult } from "../contracts";

/**
 * Reads a saved drawing: JSON text or an object, of version 2 or 1, or a bare list of shapes. Throws
 * when it is not one, or was saved by a newer version.
 */
export const parseState: <TShape extends BaseShape>(
  input: unknown,
  schema: Schema<TShape>,
  options?: MigrateOptions
) => ParseStateResult<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** Sorts a list into shapes the schema knows and the rest. */
export const validateShapes: <TShape extends BaseShape>(
  input: readonly unknown[],
  schema: Schema<TShape>
) => ValidateShapesResult<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** As `parseState`, for a file that is damaged: takes what can be read and never throws. */
export const repairState: <TShape extends BaseShape>(
  input: unknown,
  schema: Schema<TShape>,
  options?: MigrateOptions
) => ParseStateResult<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
