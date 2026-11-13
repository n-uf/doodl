import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTextLayer, renderUi } from "../test-utils/dom";
import { usePdfFind } from "../hooks/use-pdf-find";
import { FindBar } from "./find-bar";

function keydown(
  input: HTMLInputElement,
  init: KeyboardEventInit & { keyCode?: number }
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    input.dispatchEvent(event);
  });
  return event;
}

function inputOf(container: HTMLElement): HTMLInputElement {
  return container.querySelector("input") as HTMLInputElement;
}

describe("FindBar keyboard", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("flushes first and steps on Enter when the flush did not land a new query", () => {
    const calls: string[] = [];
    const ui = renderUi(
      <FindBar
        value="foo"
        onChange={() => {}}
        onFlush={() => {
          calls.push("flush");
          return false;
        }}
        onNext={() => calls.push("next")}
        onPrev={() => calls.push("prev")}
        matchCount={3}
        matchIndex={0}
      />
    );
    const input = inputOf(ui.container);

    keydown(input, { key: "Enter" });
    keydown(input, { key: "Enter", shiftKey: true });

    expect(calls).toEqual(["flush", "next", "flush", "prev"]);
  });

  it("shows match 1 instead of stepping when the flush ran a search for a changed query", () => {
    const calls: string[] = [];
    const ui = renderUi(
      <FindBar
        value="foo"
        onChange={() => {}}
        onFlush={() => {
          calls.push("flush");
          return true;
        }}
        onNext={() => calls.push("next")}
        onPrev={() => calls.push("prev")}
        matchCount={3}
        matchIndex={0}
      />
    );
    const input = inputOf(ui.container);

    keydown(input, { key: "Enter" });
    keydown(input, { key: "Enter", shiftKey: true });

    expect(calls).toEqual(["flush", "flush"]);
  });

  it("ignores Enter and Escape while an IME composition is active", () => {
    const onNext = vi.fn();
    const onFlush = vi.fn();
    const onClear = vi.fn();
    const ui = renderUi(
      <FindBar
        value="にほん"
        onChange={() => {}}
        onFlush={onFlush}
        onNext={onNext}
        onClear={onClear}
        matchCount={3}
        matchIndex={0}
      />
    );
    const input = inputOf(ui.container);

    const enter = keydown(input, { key: "Enter", isComposing: true });
    keydown(input, { key: "Escape", isComposing: true });
    // Safari / older Chrome: the commit keydown arrives with keyCode 229.
    keydown(input, { key: "Enter", keyCode: 229 });

    expect(onNext).not.toHaveBeenCalled();
    expect(onFlush).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
    expect(enter.defaultPrevented).toBe(false);

    keydown(input, { key: "Enter" });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("shows a + after the total when the list is truncated", () => {
    const ui = renderUi(
      <FindBar
        value="foo"
        onChange={() => {}}
        matchCount={150}
        matchIndex={2}
        truncated
      />
    );
    expect(ui.container.querySelector("[aria-live]")?.textContent).toBe(
      "3/150+"
    );
    ui.rerender(
      <FindBar value="foo" onChange={() => {}} matchCount={3} matchIndex={2} />
    );
    expect(ui.container.querySelector("[aria-live]")?.textContent).toBe("3/3");
  });

  it("shows the whole-word toggle only when asked and wired", () => {
    const onWholeWordChange = vi.fn();
    const hidden = renderUi(
      <FindBar
        value=""
        onChange={() => {}}
        onWholeWordChange={onWholeWordChange}
      />
    );
    expect(hidden.container.querySelector('[aria-label^="Whole word"]')).toBe(
      null
    );
    hidden.unmount();

    const shown = renderUi(
      <FindBar
        value=""
        onChange={() => {}}
        showWholeWordToggle
        wholeWord={false}
        onWholeWordChange={onWholeWordChange}
      />
    );
    const toggle = shown.container.querySelector(
      '[aria-label^="Whole word"]'
    ) as HTMLButtonElement;
    act(() => toggle.click());
    expect(onWholeWordChange).toHaveBeenCalledWith(true);
  });
});

describe("FindBar bound to usePdfFind", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("Enter during the debounce searches the typed query and shows match 1; the next Enter steps", () => {
    const layer = makeTextLayer("foo foo foo");
    let find!: ReturnType<typeof usePdfFind>;
    function Bar() {
      find = usePdfFind({
        pages: [1],
        getTextLayer: () => layer,
        getScale: () => 1,
      });
      return <FindBar find={find} />;
    }
    const ui = renderUi(<Bar />);
    const input = inputOf(ui.container);

    act(() => find.setQuery("foo"));
    expect(find.matches).toHaveLength(0); // still inside the debounce

    keydown(input, { key: "Enter" });

    expect(find.matches).toHaveLength(3);
    expect(find.activeIndex).toBe(0);
    // The pending timer was consumed; nothing re-runs later.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(find.activeIndex).toBe(0);

    // Nothing pending now: Enter steps as usual.
    keydown(input, { key: "Enter" });
    expect(find.activeIndex).toBe(1);
  });

  it("Enter during the debounce of an option toggle (same query) steps from the kept match", () => {
    const layer = makeTextLayer("foo foo foo");
    let find!: ReturnType<typeof usePdfFind>;
    function Bar() {
      find = usePdfFind({
        pages: [1],
        getTextLayer: () => layer,
        getScale: () => 1,
      });
      return <FindBar find={find} />;
    }
    const ui = renderUi(<Bar />);
    const input = inputOf(ui.container);
    act(() => find.setQuery("foo"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(find.activeIndex).toBe(0);

    act(() => find.setCaseSensitive(true));
    keydown(input, { key: "Enter" });

    expect(find.activeIndex).toBe(1);
  });
});
