import type { ServerSummary } from "@openbot/contracts/ipc";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";

/**
 * The owner may remove the unconfigured built-in local entry only while another
 * server is visible; otherwise the app would have nothing left to select.
 */
function anotherVisibleServer(servers: readonly ServerSummary[]): boolean {
  return servers.some((server) => server.id !== LOCAL_SERVER_ID && server.hidden !== true);
}

/** Read-time guard: hide the local entry only when it is safe to do so. */
export function withLocalServerRemoved(servers: readonly ServerSummary[], removed: boolean): ServerSummary[] {
  if (!removed || !anotherVisibleServer(servers)) return [...servers];
  return servers.map((server) => (server.id === LOCAL_SERVER_ID ? { ...server, hidden: true } : server));
}

/** Write-time guard, shared with the read-time one so they cannot drift. */
export function localRemovalRefusal(servers: readonly ServerSummary[]): Error | null {
  return anotherVisibleServer(servers) ? null : new Error(sourceText("error.remote.localServerRemove"));
}
