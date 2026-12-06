import type { LibraryFolder, StoredFileRow } from "@openbot/contracts/ipc";
import { libraryFolderOfFile } from "@openbot/contracts/ipc";

export type LibraryLinkResult =
  | { kind: "file"; file: StoredFileRow }
  | { kind: "missing"; name: string }
  | { kind: "ambiguous"; name: string; count: number }
  | { kind: "outside"; name: string }
  | { kind: "folders-unavailable"; name: string }
  | { kind: "incomplete"; name: string };

export interface LibraryLinkInput {
  link: string;
  fromFileId: string;
  files: readonly StoredFileRow[];
  folders: readonly LibraryFolder[];
  placement: Readonly<Record<string, string>>;
  foldersKnown?: boolean;
  truncated?: boolean;
}

export type LibraryLinkNoticeReason = "missing" | "ambiguous" | "outside" | "folders" | "incomplete";

export type LibraryLinkAction =
  | { kind: "open"; file: StoredFileRow }
  | { kind: "notice"; reason: LibraryLinkNoticeReason; name: string; count?: number }
  | { kind: "noop" };

const CONTROL = /\p{Cc}/u;
const SCHEME = /^[a-z][a-z0-9+.-]*:/iu;
const ROOTED = /^(?:[/\\]|~)/u;
const DRIVE = /^[a-z]:[/\\]/iu;
const OPENBOT_PATH = /^OpenBot[/\\](?:Shared|Agents|Bots)[/\\]/iu;
const PATH_SEPARATOR = /[/\\]/u;

export function resolveLibraryLink(input: LibraryLinkInput): LibraryLinkResult {
  const raw = input.link.trim();
  const fallbackName = lastNameSegment(raw) || raw;
  if (!raw || CONTROL.test(raw)) return { kind: "missing", name: fallbackName };
  const target = raw.split(/[?#]/u, 1)[0] ?? "";
  const decoded = decodeOnce(target);
  const name = lastNameSegment(decoded) || fallbackName;
  if (SCHEME.test(decoded) || ROOTED.test(decoded) || DRIVE.test(decoded) || OPENBOT_PATH.test(decoded))
    return { kind: "outside", name };

  const segments = decoded.split(/[/\\]+/u).filter((segment) => segment !== "" && segment !== ".");
  const fileName = segments.at(-1) ?? "";
  if (!fileName) return { kind: "missing", name: fallbackName };
  const explicitPath = PATH_SEPARATOR.test(decoded);
  const foldersKnown = input.foldersKnown !== false;
  if (!foldersKnown && explicitPath) return { kind: "folders-unavailable", name: fileName };

  const files = input.files.filter((file) => file.status === "available");
  const fromFile = files.find((file) => file.id === input.fromFileId) ?? null;
  const agentId = fromFile?.agentId ?? null;
  const byFolder = groupFilesByFolder(files, input.placement);

  let folderId = fromFile
    ? libraryFolderOfFile({ folders: [...input.folders], placement: input.placement }, fromFile)?.id
    : undefined;
  let steps = 0;
  const folderById = new Map(input.folders.map((folder) => [folder.id, folder]));
  const childFolders = groupChildFolders(input.folders);

  for (const segment of foldersKnown ? segments.slice(0, -1) : []) {
    steps += 1;
    if (steps > input.folders.length + 2) return { kind: "missing", name: fileName };
    if (segment === "..") {
      if (folderId === undefined) return { kind: "outside", name: fileName };
      folderId = folderById.get(folderId)?.parentId;
      continue;
    }
    const parent = folderId;
    const next = pickFolder(
      agentId === null ? [] : (childFolders.get(`${agentId}\u0000${parent ?? ""}`) ?? []),
      segment,
    );
    if (!next) return { kind: "missing", name: fileName };
    folderId = next;
  }

  const inFolder = (byFolder.get(folderId ?? "") ?? []).filter((file) => agentId === null || file.agentId === agentId);
  const folderMatch = pickFile(inFolder, fileName);
  if (folderMatch) return folderMatch;
  if (input.truncated === true) return { kind: "incomplete", name: fileName };
  if (explicitPath) return { kind: "missing", name: fileName };

  if (agentId !== null) {
    const sameAgent = pickFile(
      files.filter((file) => file.agentId === agentId),
      fileName,
    );
    if (sameAgent) return sameAgent;
  }

  return pickFile(files, fileName) ?? { kind: "missing", name: fileName };
}

export function libraryLinkAction(result: LibraryLinkResult, currentFileId: string): LibraryLinkAction {
  if (result.kind === "file") {
    return result.file.id === currentFileId ? { kind: "noop" } : { kind: "open", file: result.file };
  }
  if (result.kind === "ambiguous") {
    return { kind: "notice", reason: "ambiguous", name: result.name, count: result.count };
  }
  if (result.kind === "folders-unavailable") return { kind: "notice", reason: "folders", name: result.name };
  if (result.kind === "incomplete") return { kind: "notice", reason: "incomplete", name: result.name };
  return { kind: "notice", reason: result.kind, name: result.name };
}

function groupFilesByFolder(
  files: readonly StoredFileRow[],
  placement: Readonly<Record<string, string>>,
): Map<string, StoredFileRow[]> {
  const byFolder = new Map<string, StoredFileRow[]>();
  for (const file of files) {
    const folderId = placement[file.id] ?? "";
    const bucket = byFolder.get(folderId);
    if (bucket) bucket.push(file);
    else byFolder.set(folderId, [file]);
  }
  return byFolder;
}

function groupChildFolders(folders: readonly LibraryFolder[]): Map<string, LibraryFolder[]> {
  const childFolders = new Map<string, LibraryFolder[]>();
  for (const folder of folders) {
    const key = `${folder.agentId}\u0000${folder.parentId ?? ""}`;
    const bucket = childFolders.get(key);
    if (bucket) bucket.push(folder);
    else childFolders.set(key, [folder]);
  }
  return childFolders;
}

function pickFolder(folders: readonly LibraryFolder[], name: string): string | null {
  const exact = folders.filter((folder) => folder.name === name);
  if (exact.length === 1) return exact[0]?.id ?? null;
  if (exact.length > 1) return null;
  const loose = folders.filter((folder) => sameText(folder.name, name));
  return loose.length === 1 ? (loose[0]?.id ?? null) : null;
}

function pickFile(files: readonly StoredFileRow[], name: string): LibraryLinkResult | null {
  const exact = files.filter((file) => file.name === name);
  const exactOnly = exact.length === 1 ? exact[0] : undefined;
  if (exactOnly) return { kind: "file", file: exactOnly };
  if (exact.length > 1) return { kind: "ambiguous", name, count: exact.length };
  const loose = files.filter((file) => sameText(file.name, name));
  const looseOnly = loose.length === 1 ? loose[0] : undefined;
  if (looseOnly) return { kind: "file", file: looseOnly };
  if (loose.length > 1) return { kind: "ambiguous", name, count: loose.length };
  return null;
}

function sameText(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function decodeOnce(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function lastNameSegment(value: string): string {
  const segment =
    value
      .split(/[/\\?#]/u)
      .filter(Boolean)
      .at(-1) ?? "";
  return decodeOnce(segment);
}
