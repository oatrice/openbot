import type { AppTextKey } from "@openbot/i18n";
import { Archive, ArchiveRestore, ContextMenu, Mail, PanelRight, PencilLine, Trash2 } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { CopyChatLinkItems } from "../../chat-links/CopyChatLinkItems";
import { TabCloseMenu } from "./TabCloseMenu";
import { MAIN_THREAD_ID, type MarkUnreadDisabledReason, type ThreadHeaderProps, threadBusy } from "./thread-types";

const MARK_UNREAD_REASON_KEY: Record<MarkUnreadDisabledReason, AppTextKey> = {
  busy: "conversation.threads.markUnread.disabled.busy",
  queued: "conversation.threads.markUnread.disabled.queued",
  alreadyUnread: "conversation.threads.markUnread.disabled.alreadyUnread",
  closed: "conversation.threads.markUnread.disabled.closed",
  serverUnavailable: "conversation.threads.markUnread.disabled.serverUnavailable",
  unavailable: "conversation.threads.markUnread.disabled.unavailable",
  noIncomingMessage: "conversation.threads.markUnread.none",
};

export function ThreadTabMenuItems(props: {
  header: ThreadHeaderProps;
  threadId: string;
  onRename?: (() => void) | undefined;
}) {
  const { t } = useText();
  const tabs = () => props.header.tabs;
  const tab = () => tabs().find((thread) => thread.id === props.threadId);
  const target = () => tab() ?? props.header.threads.find((thread) => thread.id === props.threadId);
  const hasTab = () => tab() !== undefined || props.threadId === MAIN_THREAD_ID;
  const index = () => tabs().findIndex((thread) => thread.id === props.threadId);
  const isSide = () => target()?.kind === "side";
  const busy = () => {
    const thread = target();
    return thread ? threadBusy(thread) : false;
  };
  const canDelete = () => isSide() && props.header.onDelete !== undefined;
  const canMoveToSide = () => tab() !== undefined && isSide() && props.header.onMoveToSide !== undefined;
  const canMarkUnread = () => {
    const thread = target();
    return (
      isSide() &&
      props.header.onMarkUnread !== undefined &&
      thread !== undefined &&
      props.header.canMarkUnread?.(thread) === true &&
      !busy() &&
      thread.status.kind !== "queued"
    );
  };
  const markUnreadReason = (): MarkUnreadDisabledReason | undefined => {
    if (canMarkUnread()) return undefined;
    const thread = target();
    if (thread === undefined) return "unavailable";
    if (busy()) return "busy";
    if (thread.status.kind === "queued") return "queued";
    if (thread.unread !== undefined && thread.unread > 0) return "alreadyUnread";
    return props.header.markUnreadDisabledReason?.(thread) ?? "unavailable";
  };
  const markUnreadReasonText = () => {
    const reason = markUnreadReason();
    return reason === undefined ? undefined : t(MARK_UNREAD_REASON_KEY[reason]);
  };
  const canRemove = () => isSide() && (props.header.onArchive !== undefined || canDelete());
  const canRestore = () => target()?.kind === "archived" && props.header.onArchive !== undefined;
  const linkTarget = () => {
    const links = props.header.chatLinks;
    const agentId = props.header.agentId;
    if (!links || agentId === undefined || target()?.kind === "draft") return undefined;
    return { links, agentId, threadId: props.threadId === MAIN_THREAD_ID ? null : props.threadId };
  };
  const hasOtherActions = () =>
    props.onRename !== undefined || canMoveToSide() || linkTarget() !== undefined || canRemove() || canRestore();
  return (
    <>
      <Show when={props.onRename}>
        {(rename) => (
          <>
            <ContextMenu.Item onSelectAfterClose={() => rename()()}>
              <PencilLine class="agent-context-icon size-4" aria-hidden="true" />
              <span>{t("common.rename")}</span>
            </ContextMenu.Item>
            <ContextMenu.Separator />
          </>
        )}
      </Show>
      <Show when={isSide() && props.header.onMarkUnread !== undefined}>
        <ContextMenu.Item
          aria-disabled={canMarkUnread() ? undefined : "true"}
          aria-description={markUnreadReasonText()}
          title={markUnreadReasonText()}
          data-disabled={canMarkUnread() ? undefined : "true"}
          closeOnSelect={canMarkUnread()}
          onSelect={() => {
            if (canMarkUnread()) props.header.onMarkUnread?.(props.threadId);
          }}
        >
          <Mail class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("conversation.threads.markUnread")}</span>
        </ContextMenu.Item>
        <ContextMenu.Separator />
      </Show>
      <Show when={canMoveToSide()}>
        <ContextMenu.Item onSelect={() => props.header.onMoveToSide?.(props.threadId)}>
          <PanelRight class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("conversation.threads.toSide")}</span>
        </ContextMenu.Item>
        <ContextMenu.Separator />
      </Show>
      <Show when={linkTarget()}>
        {(link) => (
          <>
            <CopyChatLinkItems
              links={link().links}
              onCopy={(form) => link().links.copy(link().agentId, link().threadId, form)}
            />
            <Show when={hasTab()}>
              <ContextMenu.Separator />
            </Show>
          </>
        )}
      </Show>
      <Show when={hasTab()}>
        <TabCloseMenu
          nested={hasOtherActions()}
          onClose={() => props.header.onClose(props.threadId)}
          onCloseOthers={() => props.header.onCloseOthers(props.threadId)}
          onCloseLeft={() => props.header.onCloseToTheLeft(props.threadId)}
          onCloseRight={() => props.header.onCloseToTheRight(props.threadId)}
          hasOthers={tabs().some((thread) => thread.id !== props.threadId)}
          hasLeft={index() > 0}
          hasRight={index() < tabs().length - 1}
        />
      </Show>
      <Show when={canRestore()}>
        <ContextMenu.Separator />
        <ContextMenu.Item onSelect={() => props.header.onRestore(props.threadId)}>
          <ArchiveRestore class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("conversation.threads.restore")}</span>
        </ContextMenu.Item>
      </Show>
      <Show when={canRemove()}>
        <Show when={hasTab() || linkTarget() !== undefined}>
          <ContextMenu.Separator />
        </Show>
        <Show when={props.header.onArchive}>
          {(archive) => (
            <ContextMenu.Item disabled={busy()} onSelect={() => archive()(props.threadId)}>
              <Archive class="agent-context-icon size-4" aria-hidden="true" />
              <span>{t("conversation.threads.archive")}</span>
            </ContextMenu.Item>
          )}
        </Show>
        <Show when={canDelete()}>
          <ContextMenu.Item
            class="ui-action-menu-danger"
            disabled={busy() || target()?.status.kind === "queued"}
            onSelect={() => props.header.onDelete?.(props.threadId)}
          >
            <Trash2 class="agent-context-icon size-4" aria-hidden="true" />
            <span>{t("common.delete")}</span>
          </ContextMenu.Item>
        </Show>
      </Show>
    </>
  );
}
