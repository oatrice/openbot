import type { ServerSummary } from "@openbot/contracts/ipc";
import { ServerMenu } from "@openbot/ui/features/servers/ServerMenu";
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
const ALPHA = server({ id: "alpha", name: "Alpha", kind: "remote" });
const BETA = server({ id: "beta", name: "Beta", kind: "remote" });

async function openMenu(servers: ServerSummary[], onReorder?: (ids: string[]) => void) {
  const view = render(() => (
    <ServerMenu
      servers={servers}
      serverName="Local"
      view="menu"
      onViewChange={vi.fn()}
      onSelect={vi.fn()}
      onReorder={onReorder}
    />
  ));
  const trigger = screen.getByRole("button", { name: /Open server menu for Local/u });
  fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, isPrimary: true });
  fireEvent.pointerUp(trigger, { button: 0, pointerId: 1, isPrimary: true });
  await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
  return view;
}

function grips(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".server-menu-grip"));
}

describe("ServerMenu server order", () => {
  it("keeps the local server first and moves a joined server with Alt+Arrow", async () => {
    const onReorder = vi.fn();
    await openMenu([LOCAL, ALPHA, BETA], onReorder);

    const rows = screen.getAllByRole("menuitem").map((row) => row.getAttribute("aria-label") ?? "");
    expect(rows[0]).toMatch(/^Local/u);
    expect(grips()).toHaveLength(2);

    fireEvent.keyDown(screen.getByRole("menuitem", { name: /^Alpha/u }), {
      key: "ArrowDown",
      altKey: true,
    });

    expect(onReorder).toHaveBeenCalledWith(["beta", "alpha"]);
  });

  it("offers no move affordance for a single joined server", async () => {
    await openMenu([LOCAL, ALPHA], vi.fn());

    expect(grips()).toHaveLength(0);
  });

  it("offers no move affordance when the chat passes no reorder handler", async () => {
    await openMenu([LOCAL, ALPHA, BETA]);

    expect(grips()).toHaveLength(0);
  });
});
