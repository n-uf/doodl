import { describe, expect, it } from "vitest";
import {
  cssEscape,
  countSelectorSteps,
  fingerprintOf,
  isStableClass,
  looksGenerated,
  normalizeText,
  quoteAttributeValue,
} from "../generated";

describe("looksGenerated", () => {
  it.each([
    ":r1:",
    "radix-:r4:",
    "headlessui-menu-button-:r1:",
    "react-aria-12345",
    "css-1a2b3c",
    "css-k008qs",
    "sc-bdfBwQ",
    "sc-hKwDye",
    "jsx-3456789",
    "jss42",
    "emotion-0x1a2",
    "Card_body__x3F2a",
    "Button_root__abXkQ",
    "svelte-1abc2d",
    "astro-J7PV25F6",
    "a1b2c3d4e5f6",
    "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "ember1234",
    "ng-tns-c123-4",
    "item-20240101",
    // styled-components' second class, MUI/JSS counters, short-prefix hashes.
    "kLqJgf",
    "hKwDye",
    "makeStyles-root-12",
    "withStyles-root-3",
    "MuiButton-root-12",
    "jss-12",
    "jss7",
    "r-1udh08x",
    "c-9fz1qa",
    "r-kLqJg9",
  ])("flags %s as generated", (name) => {
    expect(looksGenerated(name)).toBe(true);
  });

  it.each([
    "pricing",
    "cta",
    "btn",
    "btn-primary",
    "card__title--wide",
    "col-md-6",
    "mt-4",
    "text-2xl",
    "w-100vw",
    "grid-cols-12",
    "hero-section",
    "main-nav",
    "css-grid",
    "faq",
    "tabBar",
    // A word with one number is a name, not a hash.
    "address1",
    "heading2",
    "section3",
    "col-md-6",
    "MuiButton-root",
    "r-sm",
    "c-nav",
    "report-title",
    "real-panel",
    "h1",
  ])("keeps %s", (name) => {
    expect(looksGenerated(name)).toBe(false);
  });

  it("treats an empty name as generated", () => {
    expect(looksGenerated("")).toBe(true);
  });
});

describe("isStableClass", () => {
  it("drops state classes as well as generated ones", () => {
    expect(isStableClass("cta")).toBe(true);
    expect(isStableClass("is-active")).toBe(false);
    expect(isStableClass("open")).toBe(false);
    expect(isStableClass("css-1a2b3c")).toBe(false);
  });
});

describe("fingerprintOf", () => {
  it("is t: plus six hex digits", () => {
    expect(fingerprintOf("Start free trial")).toMatch(/^t:[0-9a-f]{6}$/);
  });

  it("ignores white space differences", () => {
    expect(fingerprintOf("  Start   free\n trial ")).toBe(fingerprintOf("Start free trial"));
    expect(fingerprintOf("a b")).toBe(fingerprintOf("a b"));
  });

  it("covers only the first 64 characters", () => {
    const head = "x".repeat(64);
    expect(fingerprintOf(`${head} one tail`)).toBe(fingerprintOf(`${head} another tail`));
    expect(fingerprintOf(`y${head.slice(1)}`)).not.toBe(fingerprintOf(head));
  });

  it("tells different text apart", () => {
    expect(fingerprintOf("Start free trial")).not.toBe(fingerprintOf("Start paid trial"));
  });
});

describe("normalizeText", () => {
  it("collapses runs of white space, non-breaking spaces included", () => {
    expect(normalizeText("a \n\t b  c")).toBe("a b c");
  });
});

describe("cssEscape", () => {
  it("escapes what an identifier cannot hold", () => {
    expect(cssEscape("plain-id_1")).toBe("plain-id_1");
    expect(cssEscape("1st")).toBe("\\31 st");
    expect(cssEscape("a.b")).toBe("a\\.b");
    expect(cssEscape("a:b")).toBe("a\\:b");
    expect(cssEscape("-")).toBe("\\-");
  });
});

describe("quoteAttributeValue", () => {
  it("quotes and escapes", () => {
    expect(quoteAttributeValue("plain")).toBe('"plain"');
    expect(quoteAttributeValue('say "hi"\\')).toBe('"say \\"hi\\"\\\\"');
    expect(quoteAttributeValue("a\nb")).toBe('"a\\a b"');
  });
});

describe("countSelectorSteps", () => {
  it.each([
    ["a", 1],
    ["main > section:nth-of-type(2) > a.cta", 3],
    ["#pricing .plan:nth-of-type(2) a", 3],
    ['[data-testid="a > b c"]', 1],
    ['div[aria-label="x y"] > p', 2],
    [":is(a, b) > c", 2],
    ["a  >  b", 2],
  ])("counts %s as %i", (selector, steps) => {
    expect(countSelectorSteps(selector)).toBe(steps);
  });
});
