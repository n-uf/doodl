import { describe, expect, it } from "vitest";
import { codeParts, codeWrap } from "./code-breaks";

describe("inline code breaks", () => {
  it("cuts package names after a slash and nowhere else", () => {
    expect(codeParts("@n-uf/doodl")).toEqual(["@n-uf/", "doodl"]);
    expect(codeParts("@n-uf/doodl-react-pdf/hooks")).toEqual(["@n-uf/", "doodl-react-pdf/", "hooks"]);
    expect(codeParts("react-pdf")).toEqual(["react-pdf"]);
    expect(codeParts("https://example.com/a")).toEqual(["https://example.com/", "a"]);
  });

  it("cuts a call inside a call, and no other arguments", () => {
    expect(codeParts("JSON.stringify(serializeState(doc))")).toEqual(["JSON.stringify(", "serializeState(doc))"]);
    expect(codeParts("serializeState(createFromShapes(shapes))")).toEqual(["serializeState(", "createFromShapes(shapes))"]);
    for (const whole of ["createDoodl(canvas)", "getShapes()", "createRectShape(x, y, width, height)", "getAnnotationDisplayInfo(shape.type)"]) {
      expect(codeParts(whole)).toEqual([whole]);
    }
  });

  it("leaves tags whole", () => {
    expect(codeParts("<Doodl />")).toEqual(["<Doodl />"]);
    expect(codeParts("</script>")).toEqual(["</script>"]);
  });

  it("keeps the package names on one line", () => {
    for (const name of ["react-pdf", "pdfjs-dist", "@n-uf/doodl", "@n-uf/doodl-react", "@n-uf/doodl-react-pdf"]) expect(codeWrap(name)).toBe("never");
    expect(codeWrap("react-pdf-highlighter-extended")).toBe("phone");
    expect(codeWrap("<Doodl width={800} height={500} />")).toBe("free");
    expect(codeWrap("serializeState(createFromShapes(doodl.getShapes()))")).toBe("free");
  });
});
