import type { ServerSummary } from "@openbot/contracts/ipc";
import { ServerMenu } from "@openbot/ui/features/servers/ServerMenu";
import { createSignal } from "solid-js";
import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";

const meta = {
  title: "Servers/Server menu",
  parameters: { layout: "centered", a11y: { test: "error" } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function server(overrides: Pick<ServerSummary, "id" | "name" | "kind"> & Partial<ServerSummary>): ServerSummary {
  return {
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    state: "online",
    apiUrl: null,
    remoteDesktopAvailable: false,
    logoUrl: null,
    role: "member",
    active: false,
    ...overrides,
  };
}

const LOCAL = server({ id: "local", name: "Local", kind: "local", role: null, active: true });
const REMOTE = [
  server({ id: "alpha", name: "Alpha", kind: "remote" }),
  server({ id: "beta", name: "Beta", kind: "remote" }),
  server({ id: "gamma", name: "Gamma", kind: "remote" }),
];

function MenuDemo() {
  const [servers, setServers] = createSignal([LOCAL, ...REMOTE]);
  const reorder = (ids: string[]) => {
    setServers((list) => {
      const remote = list.filter((item) => item.kind === "remote");
      const ordered = ids.flatMap((id) => remote.filter((item) => item.id === id));
      return [...list.filter((item) => item.kind !== "remote"), ...ordered];
    });
  };
  return (
    <div style={{ padding: "48px" }}>
      <ServerMenu
        servers={servers()}
        serverName="Local"
        view="menu"
        onViewChange={fn()}
        onSelect={fn()}
        onReorder={reorder}
      />
    </div>
  );
}

export const MenuLayout: Story = { render: () => <MenuDemo /> };
