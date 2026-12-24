import type { BaseShape, DocumentOptions, DoodlDocument } from "../contracts";

/** A document of one or many pages. */
export const createDocument: <TShape extends BaseShape>(options: DocumentOptions<TShape>) => DoodlDocument<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
