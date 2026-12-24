import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";

interface TitledServer {
  id: string;
  name: string;
}

interface MainWindowTitleInput {
  activeServerId: string | null | undefined;
  servers: readonly TitledServer[];
}

export function desktopWindowTitle({
  activeServerId,
  servers,
}: MainWindowTitleInput): string {
  const baseApp = "OpenBot";
  if (!activeServerId) return `${baseApp} — No server`;
  if (activeServerId === LOCAL_SERVER_ID) return `${baseApp} — Local`;
  const active = servers.find((server) => server.id === activeServerId);
  const name = active?.name?.trim();
  if (name) return `${baseApp} — ${name}`;
  return `${baseApp} — ${activeServerId}`;
}

export function desktopWindowTitleWhenServicesUnavailable(baseTitle: string): string {
  return baseTitle;
}
