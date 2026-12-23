import type { ServerSummary } from "@openbot/contracts/ipc";

export interface LocalHiddenMigrationPlan {
  /** Select this server first, because the local row is the active one. */
  selectServerId: string | null;
  /** Persist the removal for this server. */
  localServerId: string;
}

/**
 * What the once-per-launch legacy migration does for the local row.
 * `wait` means the row is not hydrated yet: the caller must not mark the migration
 * as started, so a later refresh retries with the real state.
 */
export type LocalHiddenMigrationIntent = "unhide" | "wait" | "write" | "remove";

export function localHiddenMigrationIntent(local: Pick<ServerSummary, "hidden" | "role">): LocalHiddenMigrationIntent {
  if (local.hidden === true) return "unhide";
  if (local.role !== null) return local.hidden === undefined ? "wait" : "write";
  return "remove";
}

/**
 * The legacy `openbot:local-server-hidden` key becomes persisted state once per launch.
 * `null` means keep the key and try again on the next launch: there is no other visible
 * server to select, so removing the local entry would leave nothing to show.
 */
export function planLocalHiddenMigration(servers: readonly ServerSummary[]): LocalHiddenMigrationPlan | null {
  const local = servers.find((server) => server.kind === "local");
  if (!local) return null;
  const other = servers.find((server) => server.id !== local.id && server.hidden !== true);
  if (!other) return null;
  return { selectServerId: local.active ? other.id : null, localServerId: local.id };
}
