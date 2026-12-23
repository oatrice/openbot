import type { ServerSummary } from "@openbot/contracts/ipc";
import { ServerMenu, type ServerMenuProps } from "@openbot/ui/features/servers/ServerMenu";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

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

async function openMenu(props: Partial<ServerMenuProps> = {}): Promise<void> {
  render(() => (
    <ServerMenu
      servers={[LOCAL]}
      serverName="Local"
      view="rail"
      onViewChange={vi.fn()}
      onSelect={vi.fn()}
      onOpenSettings={vi.fn()}
      {...props}
    />
  ));
  const trigger = screen.getByRole("button", { name: /Open server menu for Local/u });
  fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, isPrimary: true });
  fireEvent.pointerUp(trigger, { button: 0, pointerId: 1, isPrimary: true });
  await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
}

describe("ServerMenu remove local", () => {
  it("renders Remove for the unconfigured Local and invokes the callback", async () => {
    const onRemoveLocal = vi.fn();
    const canRemoveLocal = vi.fn(() => true);

    await openMenu({ onRemoveLocal, canRemoveLocal });

    const remove = await screen.findByRole("menuitem", { name: "Remove server" });
    fireEvent.keyDown(remove, { key: "Enter" });

    expect(canRemoveLocal).toHaveBeenCalledWith("local");
    expect(onRemoveLocal).toHaveBeenCalledWith("local");
  });
});
