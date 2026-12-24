import type { HistoryOptions, HistoryPlugin } from "../contracts";

/** Undo and redo for `createDocument({ history })`. */
export const createHistory: (options?: HistoryOptions) => HistoryPlugin = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
