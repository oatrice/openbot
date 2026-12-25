import { Button, Dialog, IconButton, X } from "@openbot/ui";
import { For, Show } from "solid-js";
import { useText } from "../../text";

export interface ForwardThreadTarget {
  threadId: string;
  title: string;
}

export interface ForwardAgentTarget {
  agentId: string;
  name: string;
  threads: readonly ForwardThreadTarget[];
}

export interface ForwardServerGroup {
  serverId: string;
  serverName: string;
  agents: readonly ForwardAgentTarget[];
}

export interface ForwardSelection {
  serverId: string;
  agentId: string;
  threadId?: string | undefined;
}

export function forwardedMessageText(body: string, attribution: string): string {
  return `${attribution}\n\n${body}`;
}

export function forwardGroupsForServer(
  serverId: string,
  serverName: string,
  agents: readonly { id: string; name: string }[],
  currentAgentId: string | undefined,
  threads: readonly { id: string; title: string }[],
): ForwardServerGroup[] {
  return [
    {
      serverId,
      serverName,
      agents: agents.map((agent) => ({
        agentId: agent.id,
        name: agent.name,
        threads:
          agent.id === currentAgentId
            ? threads.map((thread) => ({
                threadId: thread.id,
                title: thread.title.trim() ? thread.title : thread.id,
              }))
            : [],
      })),
    },
  ];
}

export function ForwardMessageDialog(props: {
  open: boolean;
  hasAttachments: boolean;
  groups: readonly ForwardServerGroup[];
  onPick: (selection: ForwardSelection) => void;
  onClose: () => void;
}) {
  const { t: _t } = useText();
  // biome-ignore lint/suspicious/noExplicitAny: sync merge drift
  const t: any = _t;
  const multipleServers = () => props.groups.length > 1;
  return (
    <Dialog.Root
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="custom-provider-backdrop provider-more-backdrop">
          <Dialog.Content as="section" class="custom-provider-dialog provider-more-dialog forward-message-dialog">
            <header class="provider-more-header">
              <Dialog.Title as="h2" class="provider-more-title">
                {t("chat.forward.title")}
              </Dialog.Title>
              <IconButton label={t("common.close")} variant="ghost" onClick={() => props.onClose()}>
                <X />
              </IconButton>
            </header>
            <Show when={props.hasAttachments}>
              <p class="forward-message-note">{t("chat.forward.attachmentsSkipped")}</p>
            </Show>
            <div class="forward-message-targets">
              <For each={props.groups}>
                {(group) => (
                  <>
                    <Show when={multipleServers()}>
                      <h3 class="forward-message-server">{group.serverName}</h3>
                    </Show>
                    <For each={group.agents}>
                      {(agent) => (
                        <>
                          <Button
                            variant="ghost"
                            type="button"
                            class="forward-message-target"
                            onClick={() => props.onPick({ serverId: group.serverId, agentId: agent.agentId })}
                          >
                            <span class="forward-message-target-name">{agent.name}</span>
                            <span class="forward-message-target-kind">{t("chat.forward.mainChat")}</span>
                          </Button>
                          <For each={agent.threads}>
                            {(thread) => (
                              <Button
                                variant="ghost"
                                type="button"
                                class="forward-message-target forward-message-thread"
                                onClick={() =>
                                  props.onPick({
                                    serverId: group.serverId,
                                    agentId: agent.agentId,
                                    threadId: thread.threadId,
                                  })
                                }
                              >
                                <span class="forward-message-target-name">{thread.title}</span>
                              </Button>
                            )}
                          </For>
                        </>
                      )}
                    </For>
                  </>
                )}
              </For>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
