import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("restored fork chat styles", () => {
  it("styles the scroll endpoints controls and badge", () => {
    const css = read("packages/ui/src/features/conversation/styles/scroll-rail.css");
    expect(css).toMatch(/\.chat-scroll-endpoints\s*\{[^}]*position:\s*sticky/s);
    expect(css).toMatch(/\.chat-scroll-endpoints-button\.chat-scroll-endpoints-button\s*\{[^}]*width:\s*44px/s);
    expect(css).toMatch(/\.chat-scroll-endpoints-latest\s*\{/);
    expect(css).toMatch(/\.chat-scroll-endpoints-badge\s*\{/);
  });

  it("centers the scroll endpoints inside the thread view only", () => {
    const css = read("packages/ui/src/features/conversation/styles/scroll-rail.css");
    expect(css).toMatch(/\.agent-thread-scroll\s+\.chat-scroll-endpoints\s*\{[^}]*justify-content:\s*center/s);
    expect(css).toMatch(/\.chat-scroll-endpoints\s*\{[^}]*justify-content:\s*flex-end/s);
  });

  it("styles the file preview path menu", () => {
    const css = read("packages/ui/src/features/conversation/styles/file-preview.css");
    expect(css).toMatch(/\.file-preview-path-menu-header\s*\{/);
    expect(css).toMatch(/\.file-preview-path-menu\s*\{/);
    expect(css).toMatch(/\.file-preview-path-menu-path\s*\{/);
  });

  it("styles the changed files card and visible timestamps", () => {
    const css = read("packages/ui/src/features/conversation/styles/messages.css");
    for (const selector of [
      ".message-file-changes",
      ".message-file-changes-header",
      ".message-file-changes-icon",
      ".message-file-changes-total",
      ".message-file-changes-chevron",
      ".message-file-changes-list",
      ".message-file-change",
      ".message-file-change-kind",
      ".message-file-change-path",
      ".message-file-change-outside",
      ".message-file-change-lines",
      ".message-file-change-additions",
      ".message-file-change-deletions",
      ".message-file-changes-more",
    ]) {
      expect(css).toContain(selector);
    }
    expect(css).toMatch(/\.message-time\.message-time-visible\s*\{[^}]*opacity:\s*1/s);
    expect(css).toMatch(/\.message-entry-with-author \.message-file-changes\s*\{[^}]*grid-column:\s*2/s);
  });

  it("positions the toast stack action and keeps upstream styles", () => {
    const primitives = read("packages/ui/src/styles/primitives.css");
    expect(primitives).toMatch(/\.ui-toaster > \.ui-toast-stack-action\s*\{[^}]*position:\s*absolute/s);
    expect(primitives).toMatch(/\.ui-toast-stack-action \.ui-button:focus-visible\s*\{/);
    expect(primitives).toContain(".ui-file-name");
    expect(read("packages/ui/src/features/conversation/styles/messages.css")).toContain(
      ".image-generation-window-fitted .image-generation-stage",
    );
    expect(read("packages/ui/src/features/conversation/styles/file-preview.css")).toContain(
      ".file-preview-transfer-card",
    );
  });
});
