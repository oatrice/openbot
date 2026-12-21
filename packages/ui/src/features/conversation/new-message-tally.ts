import { ROUTINE_QUIET_ANSWER_ITEM_TYPE } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import type { AgentMessage } from "@openbot/ui/data";

export interface TimelineRow {
  id: string;
  countable: boolean;
}

export interface NewMessageTally {
  count: number;
  anchorId: string | undefined;
}

export function anchorNewMessages(rows: readonly TimelineRow[]): NewMessageTally {
  return { count: 0, anchorId: lastCountableId(rows) };
}

/** Do not advance the anchor over a row that is not countable yet, such as a streaming reply. */
function lastCountableId(rows: readonly TimelineRow[]): string | undefined {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row?.countable) return row.id;
  }
  return undefined;
}

export function tallyNewMessages(
  previous: NewMessageTally,
  rows: readonly TimelineRow[],
  following: boolean,
): NewMessageTally {
  if (following) return anchorNewMessages(rows);
  const latest = rows[rows.length - 1];
  if (!latest) return { count: 0, anchorId: undefined };
  const anchorIndex = previous.anchorId === undefined ? -1 : rows.findIndex((row) => row.id === previous.anchorId);
  if (anchorIndex < 0) {
    // No counted baseline yet: every countable row now is new.
    const arrived = previous.anchorId === undefined ? rows.filter((row) => row.countable).length : 0;
    return { count: previous.count + arrived, anchorId: lastCountableId(rows) };
  }
  let arrived = 0;
  for (let index = anchorIndex + 1; index < rows.length; index += 1) {
    if (rows[index]?.countable) arrived += 1;
  }
  return { count: previous.count + arrived, anchorId: lastCountableId(rows) };
}

export function countableTimelineMessage(message: AgentMessage): boolean {
  if (message.author === "you") return false;
  if (
    message.kind === "thinking" ||
    message.kind === "plan" ||
    message.kind === "subagents" ||
    message.kind === "memory-changes"
  )
    return false;
  if (silentAgentAnswer(message)) return false;
  if (message.itemType === ROUTINE_QUIET_ANSWER_ITEM_TYPE) return false;
  if (message.actionMarker && !message.exchange) return false;
  return true;
}

/** Threads count a reply once it is appended as a completed row, never a streaming delta. */
export function countableAgentThreadReply(message: AgentMessage): boolean {
  return !message.streaming && countableTimelineMessage(message);
}

const EMPTY_ENDED_ANSWER_LABEL: Readonly<Record<string, AppTextKey>> = {
  Stopped: "chat.message.stoppedBeforeText",
  Failed: "chat.message.failedBeforeText",
};

export function emptyEndedAnswerLabel(message: AgentMessage): AppTextKey | undefined {
  const label = message.status === undefined ? undefined : EMPTY_ENDED_ANSWER_LABEL[message.status];
  return label && emptyAgentAnswer(message) ? label : undefined;
}

export function silentAgentAnswer(message: AgentMessage): boolean {
  return !message.status && emptyAgentAnswer(message);
}

const VISIBLE_CHARACTER = /\S/u;

function emptyAgentAnswer(message: AgentMessage): boolean {
  return (
    message.author === "agent" &&
    (message.kind ?? "text") === "text" &&
    !message.streaming &&
    !message.actionMarker &&
    !message.questionPrompt &&
    !message.imageGeneration &&
    !message.videoGeneration &&
    !message.attachments?.length &&
    !message.reactions?.length &&
    !VISIBLE_CHARACTER.test(message.body)
  );
}
