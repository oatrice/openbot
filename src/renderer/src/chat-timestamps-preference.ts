import { createSignal } from "solid-js";

const CHAT_TIMESTAMPS_STORAGE_KEY = "openbot:chat-timestamps";

let unsavedPreference: boolean | undefined;

export function readChatTimestamps(): boolean {
  if (unsavedPreference !== undefined) return unsavedPreference;
  try {
    return window.localStorage.getItem(CHAT_TIMESTAMPS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function writeChatTimestamps(shown: boolean): void {
  try {
    window.localStorage.setItem(CHAT_TIMESTAMPS_STORAGE_KEY, String(shown));
    unsavedPreference = undefined;
  } catch {
    unsavedPreference = shown;
  }
}

const [chatTimestamps, setChatTimestampsSignal] = createSignal(readChatTimestamps());

function readStorageIntoSignal(event: StorageEvent): void {
  if (event.key !== null && event.key !== CHAT_TIMESTAMPS_STORAGE_KEY) return;
  setChatTimestampsSignal(readChatTimestamps());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", readStorageIntoSignal);
  import.meta.hot?.dispose(() => {
    window.removeEventListener("storage", readStorageIntoSignal);
  });
}

export function useChatTimestamps(): () => boolean {
  return chatTimestamps;
}

export function setChatTimestamps(shown: boolean): void {
  writeChatTimestamps(shown);
  setChatTimestampsSignal(shown);
}
