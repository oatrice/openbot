import { attachmentFileExtension, OPENABLE_ATTACHMENT_EXTENSIONS } from "@openbot/contracts/attachment-files";

const SAFE_OUTSIDE_WORKSPACE_EXTENSIONS = new Set<string>([
  ...OPENABLE_ATTACHMENT_EXTENSIONS,
  "html",
  "htm",
  "xhtml",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "toml",
  "xml",
  "webmanifest",
]);

export function canOpenWorkspaceFilePath(path: string, insideWorkspace: boolean): boolean {
  if (insideWorkspace) return true;
  const extension = attachmentFileExtension(path);
  return extension !== null && SAFE_OUTSIDE_WORKSPACE_EXTENSIONS.has(extension);
}
