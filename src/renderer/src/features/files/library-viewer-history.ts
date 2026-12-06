export const LIBRARY_VIEWER_HISTORY_LIMIT = 20;

export interface LibraryViewerHistory<T> {
  current: T | null;
  back: readonly T[];
}

export const EMPTY_LIBRARY_VIEWER_HISTORY: LibraryViewerHistory<never> = { current: null, back: [] };

export function openLibraryViewer<T>(entry: T): LibraryViewerHistory<T> {
  return { current: entry, back: [] };
}

export function openLibraryViewerLinked<T>(history: LibraryViewerHistory<T>, entry: T): LibraryViewerHistory<T> {
  if (!history.current) return openLibraryViewer(entry);
  return {
    current: entry,
    back: [...history.back, history.current].slice(-LIBRARY_VIEWER_HISTORY_LIMIT),
  };
}

export function backLibraryViewer<T>(history: LibraryViewerHistory<T>): LibraryViewerHistory<T> {
  const previous = history.back.at(-1);
  if (previous === undefined) return history;
  return { current: previous, back: history.back.slice(0, -1) };
}

export function closeLibraryViewer<T>(): LibraryViewerHistory<T> {
  return { current: null, back: [] };
}
