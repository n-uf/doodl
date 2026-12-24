import type { BaseShape, DoodlDocument, KeyboardOptions } from "../contracts";

/** Undo, redo, delete, escape, select all and nudge by keys heard at `target`. Gives back the call that ends it. */
export const bindKeyboard: <TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  target: EventTarget,
  options?: KeyboardOptions
) => () => void = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
