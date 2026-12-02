import { translateFor } from "@openbot/i18n";
import { describe, expect, it } from "vitest";
import { filePreviewError, filePreviewErrorKey } from "./file-preview-error";

const text = { t: translateFor("en"), errorMessage: (_error: unknown, fallback: string) => fallback };
const PROJECT_FILE = "/Users/oatrice/Software Project/notes/plan.md";

describe("filePreviewError", () => {
  it("asks for the folder in Agent Settings when the file is outside the agent folders", () => {
    const error = new Error("Workspace file must be inside the agent workspace.");

    expect(filePreviewErrorKey(error)).toBe("attachment.error.fileOutsideWorkspace");
    expect(filePreviewError(error, PROJECT_FILE, text)).toBe(
      "“plan.md” is outside this agent’s folders. Add its folder in Agent Settings → Folders, then try again.",
    );
  });

  it("keeps the not-found message for a missing path", () => {
    const error = new Error("Nothing exists at /Users/oatrice/Software Project/notes/plan.md in the agent workspace.");

    expect(filePreviewError(error, PROJECT_FILE, text)).toBe(
      "“plan.md” was not found at this path. It may have been moved or deleted.",
    );
  });

  it("keeps other preview failures unchanged", () => {
    expect(filePreviewError(new Error("EACCES: permission denied"), PROJECT_FILE, text)).toBe(
      "Could not preview “plan.md”. Try again.",
    );
  });
});
