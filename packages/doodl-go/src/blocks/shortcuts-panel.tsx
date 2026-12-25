"use client";

import { ANNOTATION_TOOL_DEFINITIONS, formatShortcut } from "@n-uf/doodl-react";
import type { ReactElement } from "react";

export interface ShortcutsPanelProps {
  readonly mode?: "pdf" | "text";
  readonly isMac?: boolean;
  readonly className?: string;
}

interface ShortcutRow {
  readonly label: string;
  readonly keys: readonly string[];
}

interface ShortcutSection {
  readonly title: string;
  readonly rows: readonly ShortcutRow[];
}

function detectMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? navigator.userAgent ?? "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function ShortcutsPanel({ mode = "text", isMac, className }: ShortcutsPanelProps): ReactElement {
  const mac = isMac ?? detectMacPlatform();

  const toolRows: ShortcutRow[] = ANNOTATION_TOOL_DEFINITIONS.filter((tool) => Boolean(tool.shortcut)).map((tool) => ({
    label: tool.label,
    keys: [formatShortcut(tool.shortcut!)],
  }));

  const sections: ShortcutSection[] = [
    {
      title: "Tools",
      rows: toolRows,
    },
    {
      title: "Editing & History",
      rows: [
        { label: "Undo", keys: [mac ? "⌘Z" : "Ctrl+Z"] },
        { label: "Redo", keys: [mac ? "⇧⌘Z" : "Ctrl+Y"] },
        { label: "Delete selected", keys: ["Delete", "Backspace"] },
        { label: "Clear / close", keys: ["Esc"] },
      ],
    },
    {
      title: "In the margins",
      rows: [
        { label: "Previous / next mark", keys: ["↑", "↓"] },
        { label: "Go to the mark", keys: ["Enter"] },
        { label: "Copy its text", keys: ["C"] },
      ],
    },
  ];

  if (mode === "pdf") {
    sections.push({
      title: "Document",
      rows: [
        { label: "Find in PDF", keys: [mac ? "⌘F" : "Ctrl+F"] },
        { label: "Previous / next page (single)", keys: ["←", "→"] },
        { label: "First / last page (single)", keys: ["Home", "End"] },
      ],
    });
  }

  return (
    <div className={className ? `dg-pane dg-keys ${className}` : "dg-pane dg-keys"} data-dg-mode={mode}>
      {sections.map((section) => (
        <section key={section.title} className="dg-keys-section" aria-label={section.title}>
          <h3 className="dg-keys-title">{section.title}</h3>
          {section.rows.map((row) => (
            <div key={row.label} className="dg-key-row">
              <span className="dg-key-label">{row.label}</span>
              <span className="dg-set">
                {row.keys.map((keyLabel) => (
                  <kbd key={keyLabel} className="dg-kbd">
                    {keyLabel}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
