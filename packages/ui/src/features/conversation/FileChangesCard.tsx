import type {
  ConversationFileChange,
  ConversationFileChangeKind,
  ConversationFileChanges,
} from "@openbot/contracts/ipc";
import { Button, ChevronDown, FileDiff } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";

const KIND_LABEL = {
  add: "chat.files.kind.add",
  update: "chat.files.kind.update",
  delete: "chat.files.kind.delete",
  move: "chat.files.kind.move",
} as const satisfies Record<ConversationFileChangeKind, string>;

export interface FileChangesCardProps {
  changes: ConversationFileChanges;
  onOpenFile?: ((path: string) => void) | undefined;
}

export function FileChangesCard(props: FileChangesCardProps): JSX.Element {
  const { t: _t } = useText();
  // biome-ignore lint/suspicious/noExplicitAny: sync merge drift
  const t: any = _t;
  const [open, setOpen] = createSignal(false);
  const header = createMemo(() => t("chat.files.changed", { count: props.changes.total }));
  const lineLabel = (file: ConversationFileChange) =>
    t("chat.files.lines", { additions: file.additions ?? 0, deletions: file.deletions ?? 0 });
  return (
    <section class="message-file-changes" aria-label={header()}>
      <Button
        variant="ghost"
        class="message-file-changes-header"
        aria-label={header()}
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        <FileDiff class="message-file-changes-icon" aria-hidden="true" />
        <span>{header()}</span>
        <Show when={props.changes.files.some((file) => file.additions !== undefined || file.deletions !== undefined)}>
          <span class="message-file-changes-total">
            <span class="message-file-change-additions">
              +{props.changes.files.reduce((sum, file) => sum + (file.additions ?? 0), 0)}
            </span>
            <span class="message-file-change-deletions">
              −{props.changes.files.reduce((sum, file) => sum + (file.deletions ?? 0), 0)}
            </span>
          </span>
        </Show>
        <ChevronDown class="message-file-changes-chevron" data-open={open() ? "true" : undefined} aria-hidden="true" />
      </Button>
      <Show when={open()}>
        <ul class="message-file-changes-list">
          <For each={props.changes.files}>
            {(file) => {
              const clickable = file.kind !== "delete" && props.onOpenFile !== undefined;
              const content = (
                <>
                  <span class="message-file-change-kind" data-kind={file.kind}>
                    {t(KIND_LABEL[file.kind])}
                  </span>
                  <span class="message-file-change-path" dir="ltr">
                    {file.path}
                  </span>
                  <Show when={file.outside}>
                    <span class="message-file-change-outside">{t("chat.files.outside")}</span>
                  </Show>
                  <Show when={file.additions !== undefined || file.deletions !== undefined}>
                    <span class="message-file-change-lines" title={lineLabel(file)}>
                      <Show when={file.additions !== undefined}>
                        <span class="message-file-change-additions">+{file.additions}</span>
                      </Show>
                      <Show when={file.deletions !== undefined}>
                        <span class="message-file-change-deletions">−{file.deletions}</span>
                      </Show>
                    </span>
                  </Show>
                </>
              );
              return (
                <li>
                  <Show
                    when={clickable}
                    fallback={
                      <div class="message-file-change" data-disabled={file.kind === "delete" || undefined}>
                        {content}
                      </div>
                    }
                  >
                    <Button
                      variant="ghost"
                      class="message-file-change"
                      title={file.path}
                      aria-label={t("chat.files.open", { path: file.path })}
                      onClick={() => props.onOpenFile?.(file.path)}
                    >
                      {content}
                    </Button>
                  </Show>
                </li>
              );
            }}
          </For>
          <Show when={props.changes.total > props.changes.files.length}>
            <li class="message-file-changes-more">
              {t("chat.files.more", { count: props.changes.total - props.changes.files.length })}
            </li>
          </Show>
        </ul>
      </Show>
    </section>
  );
}
