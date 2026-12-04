import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as LockedKeychain from "@/shared/lib/locked-keychain";

const FORMAT = 1;
const ROOT = "composer-drafts-v1/";
const KEY_NAME = "openbot.mobile.composer-draft-key.v1";

export interface StoredComposerDraft {
  key: string;
  serverId: string;
  text: string;
  updatedAt: number;
  id?: string;
}

const segment = (value: string) => value.replace(/[^A-Za-z0-9._-]/gu, "_").replace(/^\.+/u, "_");
const directory = () => (FileSystem.documentDirectory ? `${FileSystem.documentDirectory}${ROOT}` : null);

let keyLoad: Promise<Crypto.AESEncryptionKey | null> | null = null;

function draftKey(): Promise<Crypto.AESEncryptionKey | null> {
  keyLoad ??= (async () => {
    let stored: string | null;
    try {
      stored = await LockedKeychain.getItemAsync(KEY_NAME);
    } catch {
      return null;
    }
    if (stored) return Crypto.AESEncryptionKey.import(stored, "base64");
    const key = await Crypto.AESEncryptionKey.generate(Crypto.AESKeySize.AES256);
    await LockedKeychain.setItemAsync(KEY_NAME, await key.encoded("base64"));
    return key;
  })().catch(() => null);
  const load = keyLoad;
  void load.then((key) => {
    if (!key && keyLoad === load) keyLoad = null;
  });
  return load;
}

function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function asciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}

const nativeTextDecoder = typeof TextDecoder === "function" ? new TextDecoder() : null;

function asciiText(bytes: Uint8Array): string {
  if (nativeTextDecoder) return nativeTextDecoder.decode(bytes);
  let text = "";
  for (let index = 0; index < bytes.length; index += 8192)
    text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return text;
}

function paths(scope: string) {
  const base = segment(scope);
  const root = directory();
  return root === null ? null : { folder: root, file: `${root}${base}.bin`, next: `${root}${base}.next.bin` };
}

function decodeDrafts(value: unknown): StoredComposerDraft[] {
  if (!Array.isArray(value)) return [];
  const drafts: StoredComposerDraft[] = [];
  for (const entry of value) {
    if (!isDynamicRecord(entry)) continue;
    const record = entry;
    if (typeof record.key !== "string" || typeof record.serverId !== "string" || typeof record.text !== "string")
      continue;
    drafts.push({
      key: record.key,
      serverId: record.serverId,
      text: record.text,
      updatedAt: typeof record.updatedAt === "number" && Number.isSafeInteger(record.updatedAt) ? record.updatedAt : 0,
      ...(typeof record.id === "string" ? { id: record.id } : {}),
    });
  }
  return drafts;
}

export async function loadStoredDrafts(scope: string): Promise<StoredComposerDraft[] | null> {
  const target = paths(scope);
  const key = await draftKey();
  if (!target || !key) return null;
  if (!(await FileSystem.getInfoAsync(target.file)).exists) return null;
  try {
    const sealed = Crypto.AESSealedData.fromCombined(await FileSystem.readAsStringAsync(target.file));
    const plain = await Crypto.aesDecryptAsync(sealed, key, {
      output: "bytes",
      additionalData: asciiBytes(asciiJson([FORMAT, scope])),
    });
    const decoded = JSON.parse(asciiText(plain));
    if (!isDynamicRecord(decoded)) return null;
    if (decoded.version !== FORMAT) return null;
    return decodeDrafts(decoded.drafts);
  } catch {
    await FileSystem.moveAsync({
      from: target.file,
      to: `${target.file}.corrupt-${Date.now()}`,
    }).catch(() => undefined);
    return null;
  }
}

export async function saveStoredDrafts(scope: string, drafts: readonly StoredComposerDraft[]): Promise<void> {
  const target = paths(scope);
  const key = await draftKey();
  if (!target || !key) return;
  const sealed = await Crypto.aesEncryptAsync(asciiBytes(asciiJson({ version: FORMAT, drafts })), key, {
    additionalData: asciiBytes(asciiJson([FORMAT, scope])),
  });
  await FileSystem.makeDirectoryAsync(target.folder, { intermediates: true });
  await FileSystem.writeAsStringAsync(target.next, await sealed.combined("base64"));
  await FileSystem.deleteAsync(target.file, { idempotent: true });
  await FileSystem.moveAsync({ from: target.next, to: target.file });
}

export async function removeStoredDrafts(scope: string): Promise<void> {
  const target = paths(scope);
  if (!target) return;
  await FileSystem.deleteAsync(target.file, { idempotent: true });
  await FileSystem.deleteAsync(target.next, { idempotent: true });
}
