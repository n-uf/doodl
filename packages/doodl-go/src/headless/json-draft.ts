import { useState } from "react";
import type { JsonDraft, StudioImportResult } from "./types";

/**
 * A document's JSON in a text field. It follows the document until somebody types in it; from then on it is theirs, until
 * `commit` or `revert`. An import that fails leaves the text as it is and gives an `error`. With `initial` it begins with a
 * text that was kept from before, and what was wrong with it.
 */
export function useJsonDraft(
  serializedJson: string,
  onImport: (json: string) => StudioImportResult,
  initial?: { readonly text: string | null; readonly error?: string | null }
): JsonDraft {
  const [text, setText] = useState(initial?.text ?? null);
  const [error, setError] = useState(initial?.error ?? null);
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
