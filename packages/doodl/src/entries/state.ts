/** `@n-uf/doodl/state`: save a document, and read what this or an earlier version saved. */
export { migrateV1Shapes, migrateV1State } from "../state/migrate-v1";
export { parseState, repairState, validateShapes } from "../state/parse";
export { serializeState } from "../state/serialize";
export { STATE_VERSION } from "../state/version";

export type { MigrateOptions, ParseStateResult, SerializedDocument } from "../contracts";
