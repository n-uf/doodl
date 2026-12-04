"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { StudioApi } from "./types";

/** The "Save drawing" modal. Renders nothing while closed. */
export function SaveDialog({ api }: { api: StudioApi }) {
  if (!api.saveOpen) return null;
  return <SaveDialogBody api={api} />;
}

function SaveDialogBody({ api }: { api: StudioApi }) {
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { setSaveOpen } = api;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setSaveOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setSaveOpen]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.saveDrawing(name.trim() || "Untitled drawing");
    setSaveOpen(false);
  };

  return (
    <div
      className="modalw"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSaveOpen(false);
      }}
    >
      <form className="modal" role="dialog" aria-label="Save drawing" onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") setSaveOpen(false);
          e.stopPropagation();
        }}
      >
        <h4>Save drawing</h4>
        <input
          ref={inputRef}
          type="text"
          placeholder="Name your drawing"
          aria-label="Drawing name"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="row">
          <button type="button" data-c onClick={() => setSaveOpen(false)}>
            Cancel
          </button>
          <button type="submit" className="pri">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
