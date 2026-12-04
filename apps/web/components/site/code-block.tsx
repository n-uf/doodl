"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A fenced code block with a Copy button. The `<pre><code>` arrives as `children`, rendered on the server, so the
 * code is in the page's HTML without JavaScript; this component only adds the language label and the button.
 */
export function CodeBlock({ lang, code, children }: { lang?: string; code: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="ds-code" data-lang={lang || undefined}>
      {lang ? <span className="ds-code-lang">{lang}</span> : null}
      <button type="button" className="ds-copy" onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
      <span className="ds-sr" role="status">
        {copied ? "Copied" : ""}
      </span>
      {children}
    </div>
  );
}
