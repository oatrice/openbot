import { describe, expect, it } from "vitest";
import { composerEditorLocked } from "./ConversationComposer";

describe("composer editor lock", () => {
  it("stays editable with an agent or a channel, even while the server is offline", () => {
    expect(composerEditorLocked(true, false)).toBe(false);
    expect(composerEditorLocked(false, true)).toBe(false);
  });

  it("locks only when no conversation target is selected", () => {
    expect(composerEditorLocked(false, false)).toBe(true);
  });
});
