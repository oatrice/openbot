import type { ModelAuditFindingView, ModelAuditSnapshot, OpenBotDesktopApi } from "@openbot/contracts/ipc";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Switch,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import type { JSX } from "@solidjs/web";
import { createEffect, createStore, For, Show, untrack } from "solid-js";
import { serverCanAdminister } from "./server-capabilities";
import type { ServerSettingsSectionHost } from "./server-settings-section";

export type HostModelAuditCalls = Pick<
  OpenBotDesktopApi["modelAudit"],
  "findings" | "restore" | "getSettings" | "setSettings"
>;

export interface ServerModelAuditOptions {
  calls?: HostModelAuditCalls;
}

interface ModelAuditState {
  snapshot: ModelAuditSnapshot | null;
  loadError: string | null;
}

export interface ServerModelAuditSection {
  available: () => boolean;
  Panel: () => JSX.Element;
  resetForServer(): void;
}

export function createServerModelAuditSection(
  host: ServerSettingsSectionHost,
  visible: () => boolean,
): ServerModelAuditSection {
  const { t, errorMessage, format } = useText();
  const { props, run, busy, local } = host;
  const [state, setState] = createStore<ModelAuditState>({ snapshot: null, loadError: null });
  let generation = 0;

  const calls = (): HostModelAuditCalls => props.modelAudit?.calls ?? window.openbot.modelAudit;
  const available = () =>
    local() && props.server.kind === "local" && Boolean(props.modelAudit) && serverCanAdminister(props.server);

  function load(): void {
    const current = ++generation;
    calls()
      .findings()
      .then(
        (snapshot) => {
          if (current !== generation) return;
          setState((draft) => {
            draft.snapshot = snapshot;
            draft.loadError = null;
          });
        },
        (error: unknown) => {
          if (current !== generation) return;
          setState((draft) => {
            draft.loadError = errorMessage(error, t("server.modelAudit.loadFailed"));
          });
        },
      );
  }

  createEffect(
    () => (props.open && visible() && available() ? props.server.id : null),
    (serverId) => {
      if (serverId) untrack(load);
    },
  );

  function saveEnabled(enabled: boolean): void {
    const snapshot = state.snapshot;
    if (!snapshot || snapshot.enabled === enabled) return;
    void run("modelAuditEnabled", async () => {
      const current = state.snapshot;
      if (!current) return;
      const next = await calls().setSettings({ enabled });
      setState((draft) => {
        draft.snapshot = { ...current, ...next };
      });
    });
  }

  function restore(finding: ModelAuditFindingView): void {
    void run(`modelAuditRestore:${finding.agentId}`, async () => {
      await calls().restore({ agentId: finding.agentId });
      load();
    });
  }

  function Panel() {
    return (
      <>
        <Show when={state.loadError}>
          {(message) => (
            <Alert tone="danger" role="alert">
              <AlertContent>
                <AlertDescription>{message()}</AlertDescription>
              </AlertContent>
            </Alert>
          )}
        </Show>
        <Show when={state.snapshot}>
          {(snapshot) => (
            <>
              <Item>
                <ItemContent>
                  <ItemTitle id="server-model-audit-enabled-label">{t("server.modelAudit.enabled")}</ItemTitle>
                  <ItemDescription>{t("server.modelAudit.enabledDescription")}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Switch
                    size="sm"
                    checked={snapshot().enabled}
                    disabled={busy() !== null}
                    aria-labelledby="server-model-audit-enabled-label"
                    onChange={(enabled: boolean) => saveEnabled(enabled)}
                  />
                </ItemActions>
              </Item>
              <Show when={snapshot().baselineSummary}>
                {(summary) => (
                  <ItemDescription>
                    {t("server.modelAudit.baseline", { count: summary().findingCount })}
                  </ItemDescription>
                )}
              </Show>
              <Show when={snapshot().systemNotice}>
                {(notice) => (
                  <Alert tone="neutral">
                    <AlertContent>
                      <AlertDescription>{notice()}</AlertDescription>
                    </AlertContent>
                  </Alert>
                )}
              </Show>
              <Show
                when={snapshot().findings.length > 0}
                fallback={<ItemDescription>{t("server.modelAudit.empty")}</ItemDescription>}
              >
                <For each={snapshot().findings}>
                  {(finding) => (
                    <Item>
                      <ItemContent>
                        <ItemTitle>{finding.agentId}</ItemTitle>
                        <ItemDescription>
                          {t("server.modelAudit.finding", {
                            from: finding.currentModel ?? finding.currentProvider ?? "—",
                            to: finding.expectedModel ?? finding.reason,
                          })}
                        </ItemDescription>
                        <ItemDescription>
                          {t("server.modelAudit.detail", {
                            reason: finding.reason,
                            actor: finding.actorKind,
                            time: format.date(new Date(finding.changedAt ?? finding.lastSeenAt), {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }),
                          })}
                        </ItemDescription>
                      </ItemContent>
                      <Show when={finding.expectedModel}>
                        <ItemActions>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy() !== null}
                            onClick={() => restore(finding)}
                          >
                            {t("server.modelAudit.restore")}
                          </Button>
                        </ItemActions>
                      </Show>
                    </Item>
                  )}
                </For>
              </Show>
            </>
          )}
        </Show>
      </>
    );
  }

  return {
    available,
    Panel,
    resetForServer() {
      generation++;
      setState((draft) => {
        draft.snapshot = null;
        draft.loadError = null;
      });
    },
  };
}
