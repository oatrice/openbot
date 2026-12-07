// Imports are relative on purpose: vitest has no `@/` alias resolver.
import { describe, expect, it } from "vitest";
import { visibleActions } from "./menu-visible-actions";
import { createPremountState } from "./premount-state";

describe("thread menu open cycle", () => {
  it("shows the snapshot while open, returns live after close, and allows a second open", () => {
    const state = createPremountState<string[]>();
    const first = ["a"];
    const second = ["b"];
    state.premount();

    expect(state.show()).toBe(true);
    state.open(first);
    expect(state.state()).toBe("open");
    expect(visibleActions(state.state(), state.snapshot(), second)).toBe(first);

    state.close();
    expect(state.state()).toBe("closing");
    expect(state.snapshot()).toBeUndefined();

    state.settled();
    expect(state.state()).toBe("closed-premounted");
    expect(visibleActions(state.state(), state.snapshot(), second)).toBe(second);

    expect(state.show()).toBe(true);
    state.open(second);
    expect(state.snapshot()).toBe(second);
  });
});
