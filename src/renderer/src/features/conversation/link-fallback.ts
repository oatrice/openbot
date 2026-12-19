export type LinkFallbackKey =
  | "chat.link.fallback.remote"
  | "chat.link.fallback.disabled"
  | "chat.link.fallback.unsupported";

export type InAppLinkRoute =
  | { kind: "sign-in" }
  | { kind: "external"; fallback: LinkFallbackKey }
  | { kind: "browser" };

export interface InAppLinkState {
  readonly serverRemote: boolean;
  readonly browserEnabled: boolean;
  readonly relayableSignIn: boolean;
}

/** Decides how an http(s) or custom-scheme chat link is opened before touching the UI. */
export function inAppLinkRoute(url: string, state: InAppLinkState): InAppLinkRoute {
  const page = URL.parse(url);
  const web = page?.protocol === "http:" || page?.protocol === "https:";
  if (web && state.relayableSignIn) return { kind: "sign-in" };
  if (state.serverRemote) return { kind: "external", fallback: "chat.link.fallback.remote" };
  if (!state.browserEnabled) return { kind: "external", fallback: "chat.link.fallback.disabled" };
  if (!web) return { kind: "external", fallback: "chat.link.fallback.unsupported" };
  return { kind: "browser" };
}
