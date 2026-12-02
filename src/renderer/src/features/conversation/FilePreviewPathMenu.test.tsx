import { FilePreviewPathMenu } from "@openbot/ui/features/conversation/FilePreviewPathMenu";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PATH = "/Users/oatrice/Software Project/openbot/docs/plan.md";
const writeText = vi.fn<(value: string) => Promise<void>>();

function renderMenu(onReveal?: () => void) {
  render(() => (
    <FilePreviewPathMenu as="div" path={PATH} onReveal={onReveal}>
      <span>plan.md</span>
    </FilePreviewPathMenu>
  ));
  return screen.getByRole("group", { name: "File path actions" });
}

beforeEach(() => {
  writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("FilePreviewPathMenu", () => {
  it("shows the exact path and copies it from the right-click menu", async () => {
    const trigger = renderMenu();

    fireEvent.contextMenu(trigger);
    const copy = await screen.findByRole("menuitem", { name: `Copy path: ${PATH}` });
    expect(screen.getByText(PATH)).toBeTruthy();

    fireEvent.pointerDown(copy);
    fireEvent.pointerUp(copy);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(PATH));
  });

  it("opens with Shift+F10 for keyboard readers", async () => {
    const trigger = renderMenu();

    fireEvent.keyDown(trigger, { key: "F10", shiftKey: true });

    expect(await screen.findByRole("menuitem", { name: `Copy path: ${PATH}` })).toBeTruthy();
  });

  it("offers Reveal only when the preview can reveal the file", async () => {
    const onReveal = vi.fn();
    const trigger = renderMenu(onReveal);

    fireEvent.contextMenu(trigger);
    const reveal = await screen.findByRole("menuitem", { name: "Show file in Finder" });
    fireEvent.pointerDown(reveal);
    fireEvent.pointerUp(reveal);

    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", async () => {
    const trigger = renderMenu();
    fireEvent.contextMenu(trigger);
    const copy = await screen.findByRole("menuitem", { name: `Copy path: ${PATH}` });

    fireEvent.keyDown(copy, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("menuitem", { name: `Copy path: ${PATH}` })).toBeNull());
  });
});
