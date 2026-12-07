// Imports are relative on purpose: vitest has no `@/` alias resolver.
import { describe, expect, it } from "vitest";
import { createPremountState } from "./premount-state";

describe("createPremountState", () => {
  it("moves from closed to closed-premounted", () => {
    const state = createPremountState();
    expect(state.state()).toBe("closed");
    state.premount();
    expect(state.state()).toBe("closed-premounted");
  });

  it("measures once when show is called twice during opening", () => {
    const state = createPremountState();
    state.premount();

    expect(state.show()).toBe(true);
    expect(state.state()).toBe("opening");
    expect(state.show()).toBe(false);
    expect(state.state()).toBe("opening");
  });

  it("ignores show while the menu is open", () => {
    const state = createPremountState();
    state.premount();
    state.show();
    state.open([{ id: "t1" }]);

    expect(state.state()).toBe("open");
    expect(state.show()).toBe(false);
    expect(state.state()).toBe("open");
  });

  it("freezes the actions from the open until the close, then takes a new snapshot", () => {
    const state = createPremountState<{ id: string }[]>();
    const first = [{ id: "t1" }];
    state.premount();
    state.show();
    state.open(first);

    expect(state.snapshot()).toBe(first);

    state.close();
    expect(state.state()).toBe("closing");
    expect(state.snapshot()).toBeUndefined();

    state.settled();
    expect(state.state()).toBe("closed-premounted");

    const second = [{ id: "t2" }];
    state.show();
    state.open(second);
    expect(state.snapshot()).toBe(second);
  });
});
