import type { MobileServer } from "./workspace-types";

export function showsOnline(server: Pick<MobileServer, "state" | "resuming"> | undefined): boolean {
  return server?.state === "online" || server?.resuming === true;
}

export function showsConnecting(
  server: Pick<MobileServer, "state" | "initialConnectionPending" | "resuming"> | undefined,
): boolean {
  return Boolean(server && !showsOnline(server) && server.state === "connecting" && server.initialConnectionPending);
}
