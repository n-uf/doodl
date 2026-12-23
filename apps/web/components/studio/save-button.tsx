"use client";

import { Icon } from "./icons";
import { cx } from "./mark-text-views";
import type { StudioApi } from "./types";

/**
 * Saves the marks on screen; the name is typed in the list then (documents.tsx). It is always there, so nothing beside it
 * moves: dimmed without marks, and with a tick while the drawing that is open saves by itself.
 */
export function SaveButton({ api, id, className }: { api: StudioApi; id: string; className: string }) {
  const label = api.kept ? "Saved, and keeps saving" : "Save this drawing";
  return (
    <button type="button" className={cx(className, "svb", api.kept && "kept")} id={id} aria-label={label} title={api.kept ? label : `${label} (⌘S)`} disabled={!api.canSave} onClick={api.save}>
      <span className="two">
        <span className="ic">
          <Icon name="save" />
        </span>
        <span className="ic">
          <Icon name="check" />
        </span>
      </span>
      <span className="two" aria-hidden="true">
        <span>Save</span>
        <span>Saved</span>
      </span>
    </button>
  );
}
