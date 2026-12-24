/** The hooks: what they render for, and what they do not. */
import { createRect } from "@n-uf/doodl/shapes";
import React, { act } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createAnnotationDocument, type AnnotationShape } from "../annotation-document";
import { DoodlDocumentProvider, useDocument, useDoodlDocument, usePageShapes, useProvidedDocument } from "../document-context";
import { setUpPage } from "./harness";

const { host, render } = setUpPage();
const rect = (id: string): AnnotationShape => createRect({ id, x: 0, y: 0, width: 10, height: 10 });
const createPages = () => createAnnotationDocument({ pages: [{ id: "1" }, { id: "2" }] });

describe("usePageShapes", () => {
  it("renders for its own page alone, and never for what moves with the pointer", () => {
    const doc = createPages();
    const renders = vi.fn();
    const Page = () => {
      const shapes = usePageShapes(doc, "1");
      renders();
      return <p>{shapes.map(({ id }) => id).join()}</p>;
    };
    render(<Page />);
    expect(renders).toHaveBeenCalledTimes(1);

    act(() => {
      for (let i = 0; i < 120; i++) doc.ephemeral.set({ actorId: "local", pageId: "1", kind: "draw", shapes: [rect("preview")] });
    });
    act(() => void doc.transact("Add", (tx) => tx.add("2", rect("b"))));
    act(() => doc.setTool("rect"));
    expect(renders).toHaveBeenCalledTimes(1);

    act(() => void doc.transact("Add", (tx) => tx.add("1", rect("a"))));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(host().textContent).toBe("a");
  });
});

describe("useDocument", () => {
  it("renders for the tool, the selection and the undo, and not for a preview", () => {
    const doc = createPages();
    const renders = vi.fn();
    const Status = () => {
      const { tool, selection, history } = useDocument(doc);
      renders();
      return <p>{`${tool} ${selection.ids.length} ${history.canUndo}`}</p>;
    };
    render(<Status />);
    act(() => doc.ephemeral.set({ actorId: "local", pageId: "1", kind: "draw" }));
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => void doc.transact("Add", (tx) => (tx.add("1", rect("a")), tx.select(["a"]))));
    act(() => doc.setTool("arrow"));
    expect(host().textContent).toBe("arrow 1 true");
  });

  it("works on a server", () => {
    const doc = createAnnotationDocument({ tool: "line" });
    const Tool = () => <p>{useDocument(doc).tool}</p>;
    expect(renderToString(<Tool />)).toBe("<p>line</p>");
  });
});

describe("DoodlDocumentProvider", () => {
  it("gives its document to what is below it", () => {
    const doc = createAnnotationDocument({ tool: "eraser" });
    const Tool = () => <p>{useDocument(useDoodlDocument()).tool}</p>;
    render(
      <DoodlDocumentProvider doc={doc}>
        <Tool />
      </DoodlDocumentProvider>
    );
    expect(host().textContent).toBe("eraser");
  });

  it("is needed by useDoodlDocument", () => {
    const Lost = () => <p>{useDoodlDocument().pageIds}</p>;
    expect(() => renderToString(<Lost />)).toThrow(/DoodlDocumentProvider/);
  });

  it("is not needed by useProvidedDocument, which gives its document or none", () => {
    const doc = createAnnotationDocument({ tool: "eraser" });
    const Tool = () => <p>{useProvidedDocument()?.getSnapshot().tool ?? "none"}</p>;
    expect(renderToString(<Tool />)).toBe("<p>none</p>");
    expect(
      renderToString(
        <DoodlDocumentProvider doc={doc}>
          <Tool />
        </DoodlDocumentProvider>
      )
    ).toBe("<p>eraser</p>");
  });
});
