import type { BaseShape, MigrateOptions, SerializedDocument } from "../contracts";

/** A version 1 `doodl.state` object as version 2. `text-highlight` becomes `text-markup`, and degrees become radians. */
export const migrateV1State: (input: unknown, options?: MigrateOptions) => SerializedDocument = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The same for a bare list of version 1 shapes. */
export const migrateV1Shapes: (input: readonly unknown[], options?: MigrateOptions) => readonly BaseShape[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
