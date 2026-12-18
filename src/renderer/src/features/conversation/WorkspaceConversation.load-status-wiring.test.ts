import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The v0.88 sync dropped these props once; rendering WorkspaceConversation needs
// every renderer context, so this guards the wiring at the source boundary.
const source = readFileSync(new URL("./WorkspaceConversation.tsx", import.meta.url), "utf8");

describe("WorkspaceConversation main chat load status wiring", () => {
  it("destructures retryConversation from the conversation context", () => {
    expect(source).toMatch(/const \{[^}]*\bretryConversation\b[^}]*\} = useConversation\(\);/s);
  });

  it("passes loading, loadError and onRetryLoad to the main Conversation", () => {
    expect(source).toContain(
      'loading={activeAgent() ? conversations[activeAgent()?.id ?? ""]?.loading === true : false}',
    );
    expect(source).toContain(
      'loadError={activeAgent() ? (conversations[activeAgent()?.id ?? ""]?.loadError ?? null) : null}',
    );
    expect(source).toContain("onRetryLoad={activeAgent() ? retryConversation : undefined}");
  });
});
