import type { AttachmentSummary } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { matchAttachmentLink } from "./attachment-links";

function attachment(id: string, name: string): AttachmentSummary {
  return {
    id,
    name,
    size: 12,
    kind: "file",
    mimeType: "text/markdown",
    previewKind: "text",
    previewUrl: `/attachments/${id}`,
  };
}

describe("matchAttachmentLink", () => {
  it("finds an exact attachment name", () => {
    const match = matchAttachmentLink({
      name: "plan.md",
      messages: [{ attachments: [attachment("a", "report.md"), attachment("b", "plan.md")] }],
    });
    expect(match).toEqual({ kind: "file", attachment: expect.objectContaining({ id: "b" }) });
  });

  it("finds a name without case", () => {
    const match = matchAttachmentLink({
      name: "PLAN.md",
      messages: [{ attachments: [attachment("b", "plan.md")] }],
    });
    expect(match.kind).toBe("file");
  });

  it("counts the same attachment once across messages and references", () => {
    const plan = attachment("b", "plan.md");
    const match = matchAttachmentLink({
      name: "plan.md",
      messages: [{ attachments: [plan] }],
      references: { m1: { attachments: [plan] } },
    });
    expect(match.kind).toBe("file");
  });

  it("reports an ambiguous name", () => {
    expect(
      matchAttachmentLink({
        name: "plan.md",
        messages: [{ attachments: [attachment("a", "plan.md"), attachment("b", "plan.md")] }],
      }),
    ).toEqual({ kind: "ambiguous", count: 2 });
  });

  it("reports no match", () => {
    expect(matchAttachmentLink({ name: "gone.md", messages: [{ attachments: [] }] })).toEqual({
      kind: "none",
    });
  });

  it("ignores an empty name", () => {
    expect(matchAttachmentLink({ name: "  ", messages: [{ attachments: [attachment("a", "a.md")] }] })).toEqual({
      kind: "none",
    });
  });
});
