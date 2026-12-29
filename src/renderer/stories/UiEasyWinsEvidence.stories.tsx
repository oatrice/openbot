// @ts-nocheck
import { serializeChatTagReference } from "@openbot/contracts/chat-tag-references";
import { RichMessageText } from "@openbot/ui/features/conversation/RichMessageText";
import { ScrollEndpoints } from "@openbot/ui/features/conversation/ScrollEndpoints";
import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { STORY_INSTALLED_SKILLS } from "./fixtures";

const meta = {
  title: "Conversation/UI easy wins evidence",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Panel(props: { scope?: string; label: string; hint: string }) {
  return (
    <div style={{ display: "grid", gap: "8px" }}>
      <strong style={{ "font-size": "13px" }}>{props.label}</strong>
      <span style={{ "font-size": "12px", opacity: 0.65 }}>{props.hint}</span>
      <div
        class={props.scope}
        style={{
          position: "relative",
          height: "260px",
          width: "360px",
          border: "1px solid var(--openbot-border)",
          "border-radius": "12px",
          overflow: "hidden",
          background: "var(--openbot-surface)",
        }}
      >
        <div style={{ position: "absolute", inset: "16px", opacity: 0.35, "font-size": "12px", "line-height": 1.7 }}>
          thread content
          <br />
          scrolls here
          <br />
          ...
        </div>
        <div style={{ position: "absolute", bottom: "16px", left: 0, right: 0 }}>
          <ScrollEndpoints enabled lastScroll={240} atTop={false} atLatest={false} newMessageCount={2} />
        </div>
      </div>
    </div>
  );
}

export const ScrollEndpointsCentered: Story = {
  render: () => (
    <div style={{ display: "flex", gap: "32px", padding: "32px" }}>
      <Panel label="Main chat (unchanged)" hint=".chat-scroll-endpoints: justify-content flex-end" />
      <Panel
        scope="agent-thread-scroll"
        label="Side thread (#229, fixed)"
        hint=".agent-thread-scroll .chat-scroll-endpoints: justify-content center"
      />
    </div>
  ),
};

export const SkillChipInteractive: Story = {
  render: () => (
    <div style={{ padding: "32px", "max-width": "560px" }}>
      <RichMessageText
        body={`Use ${serializeChatTagReference("skill", "Release notes", "skill-release-notes")} to turn the latest notes into a short plan.`}
        agents={[]}
        attachments={[]}
        skills={STORY_INSTALLED_SKILLS.chief}
        onSelectAgent={fn()}
        onSelectSkill={fn()}
        onOpenLink={fn()}
        onOpenAttachment={fn()}
      />
    </div>
  ),
};
