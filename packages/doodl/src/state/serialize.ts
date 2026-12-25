import type { BaseShape, DoodlDocument, SerializedDocument, SerializeOptions } from "../contracts";
import { resolveBehavior } from "../kernel/behavior";
import { createState } from "./version";

/** The document as an object to save with `JSON.stringify`. */
export const serializeState = <TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  { metadata }: SerializeOptions = {}
): SerializedDocument<TShape> =>
  createState(
    doc.pageIds.map((id) => {
      const size = doc.getPageSize(id);
      return {
        id,
        ...(size && { size }),
        shapes: doc.getPageSnapshot(id).filter((shape) => resolveBehavior(shape.behavior).persisted),
      };
    }),
    metadata
  );
