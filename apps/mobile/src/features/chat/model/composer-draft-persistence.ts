import { useEffect, useRef } from "react";
import { useMobileSession } from "@/features/auth/context/mobile-session-context";
import { loadStoredDrafts, removeStoredDrafts, saveStoredDrafts } from "./composer-draft-files";
import { exportComposerDrafts, hydrateComposerDrafts, subscribeComposerDrafts } from "./composer-drafts";

const SAVE_DELAY_MS = 300;

export function useComposerDraftPersistence(): void {
  const { session } = useMobileSession();
  const scope = session?.user.id ?? null;
  const previousScope = useRef<string | null>(null);
  const hydrated = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const previous = previousScope.current;
    previousScope.current = scope;
    hydrated.current = false;
    if (previous !== null && previous !== scope) void removeStoredDrafts(previous);
    if (scope === null) return undefined;
    void loadStoredDrafts(scope).then((stored) => {
      if (cancelled) return;
      if (stored) hydrateComposerDrafts(stored);
      hydrated.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  useEffect(() => {
    if (scope === null) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      timer = undefined;
      if (!hydrated.current) return;
      void saveStoredDrafts(scope, exportComposerDrafts());
    };
    const unsubscribe = subscribeComposerDrafts(() => {
      if (!hydrated.current) return;
      timer ??= setTimeout(save, SAVE_DELAY_MS);
    });
    return () => {
      unsubscribe();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [scope]);
}
