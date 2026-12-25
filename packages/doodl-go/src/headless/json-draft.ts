import { useState } from "react";
import type { JsonDraft, StudioImportResult } from "./types";

/**
 * A document's JSON in a text field. It follows the document until somebody types in it; from then on it is theirs, until
 * `commit` or `revert`. An import that fails leaves the text as it is and gives an `error`.
 */
export function useJsonDraft(serializedJson: string, onImport: (json: string) => StudioImportResult): JsonDraft {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const write = (next: string | null, problem: string | null = null): void => {
    setText(next);
    setError(problem);
  };
  const draft = text ?? serializedJson;
  return {
    draft,
    isDirty: text !== null,
    error,
    setDraft: (next) => write(next === serializedJson ? null : next),
    commit() {
      const result = onImport(draft);
      write(result.ok ? null : text, result.ok ? null : result.error);
      return result;
    },
    revert: () => write(null),
  };
}
