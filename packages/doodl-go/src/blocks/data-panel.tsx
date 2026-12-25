"use client";

import { useDocument } from "@n-uf/doodl-react";
import { useId, useMemo, useState, type ReactElement } from "react";
import { downloadBlob } from "../headless/export-page";
import { useJsonDraft } from "../headless/json-draft";
import { guardAriaDisabled } from "../headless/shortcuts";
import type { StudioController } from "../headless/types";

export interface DataPanelProps {
  readonly controller: StudioController;
  readonly className?: string;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The document as JSON, to copy, save, change and bring back, and its page as a picture. */
export function DataPanel(props: DataPanelProps): ReactElement {
  // (a draft is of one document: it is never imported into the other mode's)
  return <DataDraft key={props.controller.mode} {...props} />;
}

function DataDraft({ controller, className }: DataPanelProps): ReactElement {
  const { doc, exportJSON, importJSON, exportPage } = controller;
  const { pages, activePageId, readOnly } = useDocument(doc);
  const json = useMemo(() => {
    void pages;
    return exportJSON();
  }, [exportJSON, pages]);
  const { draft, isDirty, error, setDraft, commit, revert } = useJsonDraft(json, (text) => importJSON(text, { recordHistory: true }));
  const [status, setStatus] = useState("");
  const errorId = useId();

  const runImport = (): void => {
    const { ok, dropped } = commit();
    setStatus(ok ? `Imported.${dropped ? ` Left out, not valid: ${dropped}.` : ""}` : "");
  };
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(draft);
      setStatus("Copied.");
    } catch (problem) {
      setStatus(`Not copied: ${messageOf(problem)}`);
    }
  };
  const savePage = async (format: "svg" | "png"): Promise<void> => {
    try {
      downloadBlob(await exportPage(format), `annotations-${activePageId}.${format}`);
      setStatus(`Saved as ${format.toUpperCase()}.`);
    } catch (problem) {
      setStatus(`Not saved: ${messageOf(problem)}`);
    }
  };
  const button = (label: string, run: () => void, isOff = false, look = "dg-btn-outline"): ReactElement => (
    <button type="button" className={`dg-btn ${look}`} aria-disabled={isOff || undefined} onClick={guardAriaDisabled(run)}>
      {label}
    </button>
  );

  return (
    <div className={className ? `dg-pane dg-data ${className}` : "dg-pane dg-data"}>
      <textarea
        className="dg-code"
        aria-label="Annotations JSON"
        aria-invalid={error !== null || undefined}
        aria-describedby={error === null ? undefined : errorId}
        spellCheck={false}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setStatus("");
        }}
      />
      {error !== null && (
        <p id={errorId} className="dg-error" role="alert">
          {error}
        </p>
      )}
      <div className="dg-row">
        {button("Import", runImport, readOnly || !isDirty, "dg-btn-solid")}
        {button("Revert", () => (revert(), setStatus("")), !isDirty)}
        {button("Copy JSON", () => void copy())}
        {button("Download", () => {
          downloadBlob(new Blob([draft], { type: "application/json" }), "annotations.json");
          setStatus("Saved as JSON.");
        })}
        {button("SVG", () => void savePage("svg"))}
        {button("PNG", () => void savePage("png"))}
        <span className="dg-status" role="status" aria-live="polite">
          {status || (readOnly ? "Read-only: nothing can be imported." : isDirty ? "Changed, not imported yet." : "")}
        </span>
      </div>
    </div>
  );
}
