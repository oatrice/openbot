import type { AgentBackupModels } from "@openbot/contracts/ipc";
import { BackupModelsPage } from "@openbot/ui/features/conversation/BackupModels";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORY_AGENT_STATUS, STORY_MODELS } from "../../preview/fixtures";

const OWN = { provider: "claude", model: "claude-sonnet-5" } as const;
const VALUE: AgentBackupModels = {
  automatic: false,
  order: [
    { provider: "codex", model: "gpt-6-luna" },
    { provider: "codex", model: "gpt-5.6-terra" },
    { provider: "claude", model: "claude-haiku-5" },
  ],
};

const originalRect = HTMLElement.prototype.getBoundingClientRect;

function stubRows(): void {
  HTMLElement.prototype.getBoundingClientRect = function measured(this: HTMLElement) {
    const row = this.closest<HTMLElement>("[data-sortable-index]");
    const index = row ? Number(row.dataset.sortableIndex) : 0;
    const top = index * 40;
    return {
      x: 0,
      y: top,
      top,
      left: 0,
      width: 320,
      height: 40,
      right: 320,
      bottom: top + 40,
      toJSON: () => ({}),
    };
  };
}

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

function renderPage(onChange: (next: AgentBackupModels | null) => void) {
  return render(() => (
    <BackupModelsPage
      agentName="Chief"
      ownModel="Claude Sonnet 5"
      own={OWN}
      value={VALUE}
      source={{ modelOptions: STORY_MODELS, providers: STORY_AGENT_STATUS.providers }}
      onChange={onChange}
    />
  ));
}

function grips(): HTMLElement[] {
  return screen.getAllByRole("button", { name: /Drag .* to reorder/u });
}

function rowOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(".backup-models-row .backup-models-name")).map(
    (row) => row.textContent ?? "",
  );
}

describe("BackupModelsPage row sorting", () => {
  it("moves a row to the pointer position and saves the new order", () => {
    stubRows();
    const onChange = vi.fn();
    renderPage(onChange);
    const [grip] = grips();
    if (!grip) throw new Error("no drag handle");
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientY: 20,
    });
    // Pointer over the middle of the third row.
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 100 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toEqual({
      automatic: false,
      order: [
        { provider: "codex", model: "gpt-5.6-terra" },
        { provider: "claude", model: "claude-haiku-5" },
        { provider: "codex", model: "gpt-6-luna" },
      ],
    });
  });

  it("keeps the order when the drag is cancelled with Escape", () => {
    stubRows();
    const onChange = vi.fn();
    const { container } = renderPage(onChange);
    const before = rowOrder(container);

    const [grip] = grips();
    if (!grip) throw new Error("no drag handle");
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientY: 20,
    });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 100 });
    fireEvent.keyDown(window, { key: "Escape" });

    expect(onChange).not.toHaveBeenCalled();
    expect(rowOrder(container)).toEqual(before);
  });

  it("drops the drag listeners when the page unmounts mid-drag", () => {
    stubRows();
    const onChange = vi.fn();
    const { unmount } = renderPage(onChange);
    const [grip] = grips();
    if (!grip) throw new Error("no drag handle");
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientY: 20,
    });
    unmount();

    fireEvent.pointerMove(window, { pointerId: 1, clientY: 100 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the move buttons working", () => {
    const onChange = vi.fn();
    renderPage(onChange);

    const [down] = screen.getAllByRole("button", { name: /Move .* down/u });
    if (!down) throw new Error("no move down button");
    fireEvent.click(down);

    expect(onChange).toHaveBeenCalledWith({
      automatic: false,
      order: [
        { provider: "codex", model: "gpt-5.6-terra" },
        { provider: "codex", model: "gpt-6-luna" },
        { provider: "claude", model: "claude-haiku-5" },
      ],
    });
  });
});
