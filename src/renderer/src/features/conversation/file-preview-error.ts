import { type AppTranslate, matchingSourceKeys } from "@openbot/i18n";
import { currentText } from "@openbot/ui/text";
import { normalizeMessage } from "@openbot/user-errors/reference";

const MISSING_PATH_KEYS = new Set([
  "error.backend.workspacePathMissing",
  "error.backend.workspacePathMissingForMember",
]);
const OUTSIDE_WORKSPACE_KEYS = new Set(["error.backend.workspaceFileOutside"]);

export type FilePreviewErrorKey = "attachment.error.fileNotFound" | "attachment.error.fileOutsideWorkspace";

export function filePreviewErrorKey(error: unknown): FilePreviewErrorKey | null {
  const keys = matchingSourceKeys(normalizeMessage(error));
  if (keys.some((key) => MISSING_PATH_KEYS.has(key))) return "attachment.error.fileNotFound";
  if (keys.some((key) => OUTSIDE_WORKSPACE_KEYS.has(key))) return "attachment.error.fileOutsideWorkspace";
  return null;
}

function decodedPath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

type PreviewErrorText = {
  t: AppTranslate;
  errorMessage: (error: unknown, fallback: string) => string;
};

export function filePreviewError(error: unknown, path: string, text: PreviewErrorText = currentText()): string {
  const { t, errorMessage } = text;
  const name = decodedPath(path).replaceAll("\\", "/").split("/").pop() || t("attachment.error.fileFallback");
  if (error instanceof Error && /\bENOENT\b/u.test(error.message)) {
    return t("attachment.error.fileNotFound", { name });
  }
  const key = filePreviewErrorKey(error);
  if (key === "attachment.error.fileNotFound") return t(key, { name });
  if (key === "attachment.error.fileOutsideWorkspace") return t(key, { name });
  const fallback = t("attachment.error.previewFile", { name });
  return errorMessage(error, fallback);
}
