import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";

interface TitledServer {
  id: string;
  name: string;
}

interface MainWindowTitleInput {
  baseTitle: string;
  activeServerId: string | null | undefined;
  servers: readonly TitledServer[];
}

export function desktopWindowTitle({ baseTitle, activeServerId, servers }: MainWindowTitleInput): string {
  if (!activeServerId) return `${baseTitle} — No server`;
  if (activeServerId === LOCAL_SERVER_ID) return baseTitle;
  const active = servers.find((server) => server.id === activeServerId);
  const name = active?.name?.trim();
  if (name) return `${baseTitle} — ${name}`;
  return `${baseTitle} — ${activeServerId}`;
}

export function desktopWindowTitleWhenServicesUnavailable(baseTitle: string): string {
  return baseTitle;
}
