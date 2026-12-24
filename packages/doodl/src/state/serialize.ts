import type { BaseShape, DoodlDocument, SerializedDocument, SerializeOptions } from "../contracts";

/** The document as an object to save with `JSON.stringify`. */
export const serializeState: <TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  options?: SerializeOptions
) => SerializedDocument<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
