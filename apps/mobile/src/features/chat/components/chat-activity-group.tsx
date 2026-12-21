import type { MobileTranslate } from "@openbot/i18n/mobile";
import CircleX from "lucide-react-native/icons/circle-x";
import Layers from "lucide-react-native/icons/layers";
import { useContext } from "react";
import { View } from "react-native";
import { BloubAvatarThumbnail } from "@/features/agents/components/bloub-avatar";
import type {
  ChatMessage,
  ExchangeGroup,
  ExchangeMarker,
  RoutineMarker,
  RoutineRunGroup,
} from "@/features/chat/model/chat-messages";
import type { MobileAgent } from "@/features/workspace/context/mobile-workspace-context";
import { useText } from "@/shared/lib/text";
import { CircleX, Layers } from "@/shared/ui/icons";
import { ACTIVITY_ICON_SIZE, ChatActivityLine, ExpandChevron, useActivityColors } from "./chat-activity-line";
import { ChatExchangeGroup, ChatExchangeMarker } from "./chat-exchange-marker";
import { RoutineGroupsContext, RoutineMarkerRow, RoutineRunGroupRow } from "./chat-routine-marker";
import { useKeptOpen } from "./use-kept-open";

// `chat-messages` and `chat-exchange-marker` in this tree do not export the
// activity-group model, so it is kept local to this component.
type MarkerContext = {
  agents: MobileAgent[];
  agentsById: ReadonlyMap<string, MobileAgent>;
};

type RoutingMarker = Extract<ChatMessage, { kind: "channel-routing" }>;

type ActivityItem = RoutineMarker | RoutineRunGroup | ExchangeGroup | ExchangeMarker | RoutingMarker;

interface ActivityGroup {
  id: string;
  items: ActivityItem[];
}

const AVATAR_SIZE = 16;

function activityRuns(group: ActivityGroup): RoutineMarker[] {
  return group.items.flatMap((item) =>
    item.kind === "routine" ? [item] : item.kind === "routine-run-group" ? [...item.runs] : [],
  );
}

function activityExchanges(group: ActivityGroup): ExchangeMarker[] {
  return group.items.flatMap((item) =>
    item.kind === "exchange" ? [item] : item.kind === "exchange-group" ? [...item.exchanges] : [],
  );
}

function exchangeParticipants(
  exchanges: readonly ExchangeMarker[],
  agentsById: ReadonlyMap<string, MobileAgent>,
  t: MobileTranslate,
) {
  const ids = [
    ...new Set(
      exchanges.flatMap(({ exchange }) =>
        exchange.direction === "incoming" ? [exchange.senderAgentId] : exchange.recipientAgentIds,
      ),
    ),
  ];
  const participants = ids.map((id) => agentsById.get(id));
  return {
    count: ids.length,
    agents: participants,
    label:
      ids.length === 1
        ? (participants[0]?.name ?? t("mobile.chat.exchange.unknownAgent"))
        : t("mobile.chat.exchange.agentCount", { count: ids.length }),
  };
}

function AgentStack({ agents }: { agents: (MobileAgent | undefined)[] }) {
  const shown = agents.filter((agent): agent is MobileAgent => agent !== undefined).slice(0, 3);
  if (!shown.length) return null;
  return (
    <View className="flex-row">
      {shown.map((agent, index) => (
        <View key={agent.id} style={index ? { marginLeft: -6 } : undefined}>
          <BloubAvatarThumbnail
            agentId={agent.id}
            serverId={agent.serverId}
            hue={agent.avatarHue}
            color={agent.avatarColor}
            seed={agent.avatarSeed}
            size={AVATAR_SIZE}
          />
        </View>
      ))}
    </View>
  );
}

export function ChatActivityGroup({ group, agents, agentsById }: MarkerContext & { group: ActivityGroup }) {
  const { t, format } = useText();
  const colors = useActivityColors();
  const { collapse } = useContext(RoutineGroupsContext);
  const [open, setOpen] = useKeptOpen(`activity:${group.id}`, !collapse);
  const runs = activityRuns(group);
  const exchanges = activityExchanges(group);
  const {
    count: agentCount,
    agents: participants,
    label: agentsLabel,
  } = exchangeParticipants(exchanges, agentsById, t);
  const items = format.list(
    [
      runs.length > 0 ? t("mobile.chat.activityGroup.runs", { count: runs.length }) : null,
      exchanges.length > 0 ? t("mobile.chat.activityGroup.messages", { count: exchanges.length }) : null,
    ].filter((part) => part !== null),
  );
  const failedRun = runs.find((run) => run.event === "failed");
  return (
    <View>
      <ChatActivityLine
        icon={
          failedRun ? (
            <CircleX size={ACTIVITY_ICON_SIZE} color={colors.danger} />
          ) : (
            <Layers size={ACTIVITY_ICON_SIZE} color={colors.muted} />
          )
        }
        label={agentCount > 0 ? t("mobile.chat.activityGroup.group", { items }) : items}
        name={agentCount > 0 ? agentsLabel : undefined}
        nameIcon={<AgentStack agents={participants} />}
        accessibilityLabel={[
          t(open ? "mobile.chat.activityGroup.hide" : "mobile.chat.activityGroup.show", {
            items,
            agents: agentsLabel,
          }),
          failedRun ? t(failedRun.label) : null,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        trailing={<ExpandChevron open={open} />}
      />
      {open ? (
        <View className="ps-5">
          {group.items.map((item) => (
            <ActivityItemRow key={item.id} item={item} agents={agents} agentsById={agentsById} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ActivityItemRow({ item, agents, agentsById }: MarkerContext & { item: ActivityItem }) {
  if (item.kind === "routine") return <RoutineMarkerRow message={item} />;
  if (item.kind === "routine-run-group") return <RoutineRunGroupRow group={item} />;
  if (item.kind === "exchange-group") return <ChatExchangeGroup group={item} agents={agents} agentsById={agentsById} />;
  return <ChatExchangeMarker message={item} agents={agents} agentsById={agentsById} />;
}
