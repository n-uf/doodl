// @vitest-environment jsdom
/**
 * Text selection mode "host" is the document's (i1245): useAnnotationDocument
 * sets it at creation and whenever the option changes, and hands the document's
 * text-selection reports to its callbacks (the latest ones). A page layer takes
 * no mode of its own. What the engine does in the mode is doodl's
 * host-text-selection.test.ts.
 */

import type { AnnotationDocument, PendingTextSelection, TextSelectionMode, TextSelectionPress } from "@n-uf/doodl";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useAnnotationDocument } from "../document-annotation";
import type { PageAnnotationLayerProps } from "../page-annotation-layer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

interface Props {
  mode?: TextSelectionMode;
  onEnd?: (s: PendingTextSelection) => void;
  onPress?: (p: TextSelectionPress) => void;
  out: { doc: AnnotationDocument | null; modeAtCreation?: TextSelectionMode };
}

function Host({ mode, onEnd, onPress, out }: Props): null {
  const doc = useAnnotationDocument({ textSelection: mode, onTextSelectionEnd: onEnd, onTextSelectionPress: onPress });
  if (!out.doc) out.modeAtCreation = doc.textSelectionMode;
  out.doc = doc;
  return null;
}

const SELECTION: PendingTextSelection = { id: "s1", parts: [{ pageId: "1", rects: [], text: "word" }], text: "word" };

describe("useAnnotationDocument: the text selection mode", () => {
  it("is set at creation and follows the option", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const out: Props["out"] = { doc: null };
    act(() => root.render(<Host mode="host" out={out} />));
    expect(out.modeAtCreation, "the document is created in the mode").toBe("host");
    act(() => root.render(<Host mode="commit" out={out} />));
    expect(out.doc!.textSelectionMode, "the mode follows the option").toBe("commit");
    act(() => root.render(<Host out={out} />));
    expect(out.doc!.textSelectionMode, "no option leaves the mode as it is").toBe("commit");
    act(() => root.unmount());
  });

  it("with no option the document is in commit mode", () => {
    const root = createRoot(document.createElement("div"));
    const out: Props["out"] = { doc: null };
    act(() => root.render(<Host out={out} />));
    expect(out.doc!.textSelectionMode).toBe("commit");
    act(() => root.unmount());
  });

  it("hands the document's reports to the latest callbacks", () => {
    const root = createRoot(document.createElement("div"));
    const out: Props["out"] = { doc: null };
    const first: string[] = [];
    const latest: string[] = [];
    act(() => root.render(<Host mode="host" out={out} onEnd={(s) => first.push(s.id)} />));
    act(() =>
      root.render(
        <Host
          mode="host"
          out={out}
          onEnd={(s) => latest.push(`end ${s.id}`)}
          onPress={(p) => latest.push(`press ${p.pending} ${p.continues}`)}
        />,
      ),
    );
    out.doc!.reportTextSelection("textSelectionEnd", SELECTION);
    out.doc!.reportTextSelection("textSelectionPress", { pending: "s1", continues: true });
    expect(latest, "the callbacks hear the reports").toEqual(["end s1", "press s1 true"]);
    expect(first).toEqual([]);
    act(() => root.unmount());
  });

  it("a page layer takes no mode of its own", () => {
    const props: Partial<PageAnnotationLayerProps> = {
      // @ts-expect-error the mode is the document's, never a page's
      textSelection: "host",
    };
    expect(props).toBeTruthy();
  });
});
