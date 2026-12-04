import { showsConnecting, showsOnline } from "../../workspace/model/server-presence";
import type { MobileServer } from "../../workspace/model/workspace-types";

export const CONNECTING_INDICATOR_DELAY_MS = 175;

export type ServerAvatarDotTone = "success" | "warning" | "danger" | "offline";

export interface ServerAvatarPresentation {
  connecting: boolean;
  dotTone: ServerAvatarDotTone;
  muted: boolean;
}

export function serverAvatarPresentation(
  server: Pick<MobileServer, "state" | "initialConnectionPending" | "resuming">,
  showStatus: boolean,
): ServerAvatarPresentation {
  const online = showsOnline(server);
  const connecting = showStatus && showsConnecting(server);
  return {
    connecting,
    dotTone: online ? "success" : server.state === "error" ? "danger" : connecting ? "warning" : "offline",
    muted: showStatus && !online && !connecting,
  };
}

export function shouldShowConnectingIndicator(connecting: boolean, elapsedMs: number): boolean {
  return connecting && elapsedMs >= CONNECTING_INDICATOR_DELAY_MS;
}
