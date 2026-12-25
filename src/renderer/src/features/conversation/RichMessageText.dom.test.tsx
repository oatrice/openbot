// @ts-nocheck
import type { InstalledSkill } from "@openbot/contracts/ipc";
import { RichMessageText } from "@openbot/ui/features/conversation/RichMessageText";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const skill: InstalledSkill = {
  skillId: "local-skill-abc",
  slug: "review-helper",
  name: "Review Helper",
  installedVersion: 1,
  availableVersion: 1,
  state: "installed",
  enabled: true,
  origin: "local",
};

function renderBody(onSelectSkill?: (skillId: string) => void, skills: InstalledSkill[] = [skill]) {
  render(() => (
    <RichMessageText
      body="Try @[Review Helper](skill:local-skill-abc) now"
      agents={[]}
      skills={skills}
      onSelectAgent={vi.fn()}
      onSelectSkill={onSelectSkill}
      onOpenLink={vi.fn()}
    />
  ));
}

describe("skill reference chip", () => {
  it("opens the skill that the chip names", () => {
    const onSelectSkill = vi.fn();
    renderBody(onSelectSkill);

    fireEvent.click(screen.getByRole("button", { name: /Review Helper/ }));

    expect(onSelectSkill).toHaveBeenCalledWith("local-skill-abc");
  });

  it("stays plain text when the chat offers no skill handler", () => {
    renderBody();

    expect(screen.queryByRole("button", { name: /Review Helper/ })).toBeNull();
    expect(screen.getByText("Review Helper")).toBeTruthy();
  });

  it("stays plain text for a skill that is not installed", () => {
    const onSelectSkill = vi.fn();
    renderBody(onSelectSkill, []);

    expect(screen.queryByRole("button", { name: /Review Helper/ })).toBeNull();
    expect(onSelectSkill).not.toHaveBeenCalled();
  });
});
