import {
  type AttachmentDownloadProgress,
  agentAccessRank,
  canPreviewAttachment,
  type FilePreview,
  type ServerSummary,
} from "@openbot/contracts/ipc";
import { AGENT_ACCESS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-access-v1";
import { LIBRARY_FOLDERS_CAPABILITY } from "@openbot/contracts/team-protocol/library-folders-v1";
import { classifyFailure } from "@openbot/telemetry";
import type { AgentProfile } from "@openbot/ui/data";
import type { AttachmentMediaSource } from "@openbot/ui/features/conversation/AttachmentCards";
import type { FileTransferProgress } from "@openbot/ui/features/conversation/FileTransferTooltip";
import type { StoredFileAction, StoredFileRow } from "@openbot/ui/features/files/files-view";
import { LibraryPage } from "@openbot/ui/features/files/LibraryPage";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo, createSignal, flush, Loading, lazy, onCleanup, Show, untrack } from "solid-js";
import { actionToast } from "../../action-toast";
import { usePlatform } from "../../platform";
import {
  attachmentFilePreview,
  openedAttachmentUrl,
  remoteAttachmentUrlWith,
} from "../conversation/attachment-preview";
import { type AgentLevelsSource, createAgentLevels } from "../conversation/message-delete-access";
import { useRemoteChatContent } from "../servers/remote-chat-content";
import { serverRoleCanAdminister, serverSupportsCapability } from "../servers/server-capabilities";
import type { FilesPort } from "./files-port";
import { libraryLinkAction, resolveLibraryLink } from "./library-file-links";
import { createLibraryFolders } from "./library-folders";
import {
  readLibraryCollapsedRows,
  readLibraryFavorites,
  saveLibraryCollapsedRows,
  saveLibraryFavorites,
} from "./library-rows-storage";
import {
  backLibraryViewer,
  closeLibraryViewer,
  EMPTY_LIBRARY_VIEWER_HISTORY,
  type LibraryViewerHistory,
  openLibraryViewer,
  openLibraryViewerLinked,
} from "./library-viewer-history";
import { canManageStorage, createServerAgents, createStorageUsage, LIBRARY_FILES_INPUT } from "./storage-usage";
import { escapeClosesViewer } from "./viewer-escape";

const FilePreviewPanel = lazy(() => import("../conversation/FilePreviewPanel"));

const VIEWER_WIDTH = 4000;

function thumbnailUrl(file: StoredFileRow): string | null {
  if (file.previewUrl === null || file.previewKind !== "image") return file.previewUrl;
  return remoteAttachmentUrlWith(file.previewUrl, "preview");
}

interface Viewing {
  file: StoredFileRow;
  preview: FilePreview;
  origin: HTMLElement | undefined;
}

export interface ServerLibraryProps {
  serverId: string;
  server: ServerSummary | undefined;
  calls: () => FilesPort;
  levels: Pick<AgentLevelsSource, "readLevels" | "onLevelsChanged">;
  onShowInChat: (agentId: string, messageId: string) => void;
  onOpenUrl: (url: string) => void;
  mediaSource?: AttachmentMediaSource | undefined;
  opensFiles?: boolean | undefined;
  onPlayGame?: ((agentId: string) => void) | undefined;
}

export function ServerLibrary(props: ServerLibraryProps) {
  const { t, errorMessage } = useText();
  const platform = usePlatform();
  const storage = createStorageUsage(() => ({ serverId: props.serverId, input: LIBRARY_FILES_INPUT }), props.calls);
  const agents = createServerAgents(() => props.serverId, props.calls);
  const remoteChatContent = useRemoteChatContent();
  const [viewer, setViewer] = createSignal<LibraryViewerHistory<Viewing>>(EMPTY_LIBRARY_VIEWER_HISTORY);
  const viewing = () => viewer().current;
  const agentIds = createMemo(() => new Set((agents() ?? []).map((agent) => agent.id)));
  const fileAgents = createMemo(
    () => new Map((storage.state.usage?.files ?? []).map((file) => [file.id, file.agentId] as const)),
  );
  const levelsServerId = () => {
    const current = props.server;
    return current?.kind === "remote" &&
      !serverRoleCanAdminister(current) &&
      serverSupportsCapability(current, AGENT_ACCESS_CAPABILITY)
      ? current.id
      : null;
  };
  const level = createAgentLevels({ levelsServerId, ...props.levels });
  const canOrganize = (agentId: string) => {
    if (levelsServerId() === null) return true;
    const known = level(agentId);
    return known !== undefined && agentAccessRank(known) >= agentAccessRank("chat");
  };
  const folders = createLibraryFolders(
    () => props.serverId,
    () => ({ agentIds: agentIds(), fileAgent: (fileId) => fileAgents().get(fileId) }),
    props.calls,
  );
  createEffect(
    () => storage.state.loading,
    (loading, was) => {
      if (was === true && !loading) folders.reload();
    },
  );
  const foldersLoading = () => !folders.ready() && serverSupportsCapability(props.server, LIBRARY_FOLDERS_CAPABILITY);
  const hasFolders = () => (folders.snapshot() || foldersLoading() ? "" : undefined);
  const canDelete = () => {
    const current = props.server;
    return current ? canManageStorage(current) : false;
  };
  const macWindowControls = () => platform.appInfo()?.platform === "darwin";
  const filesFromServer = () => props.opensFiles === false || props.server?.kind === "remote";
  const [transfer, setTransfer] = createSignal<AttachmentDownloadProgress | null>(null);
  const stopTransfers = props.calls().onFileTransfer?.((progress) => {
    const viewed = untrack(() => ({ serverId: props.serverId, fileId: viewing()?.file.id }));
    if (progress.serverId === viewed.serverId && progress.attachmentId === viewed.fileId) setTransfer(progress);
  });
  onCleanup(() => stopTransfers?.());
  const viewedTransfer = (): FileTransferProgress | undefined => {
    const current = transfer();
    return current && current.attachmentId === viewing()?.file.id ? current : undefined;
  };

  function saveCollapsedRows(keys: readonly string[]): void {
    saveLibraryCollapsedRows(
      untrack(() => props.serverId),
      keys,
    );
  }

  function saveFavorites(keys: readonly string[]): void {
    saveLibraryFavorites(
      untrack(() => props.serverId),
      keys,
    );
  }

  function showInChat(file: StoredFileRow): void {
    if (file.agentId && file.messageId) props.onShowInChat(file.agentId, file.messageId);
  }

  function act(file: StoredFileRow, action: StoredFileAction): Promise<void> {
    if (transfer()?.attachmentId === file.id) setTransfer(null);
    return storage.fileAction(file, action, { onShowInChat: showInChat });
  }

  let openRequest = 0;
  let linkRequest = 0;
  const cancelOpen = () => {
    openRequest += 1;
  };
  createEffect(
    () => props.serverId,
    () => cancelOpen(),
  );
  onCleanup(cancelOpen);

  async function open(file: StoredFileRow, origin: HTMLElement | undefined): Promise<void> {
    linkRequest += 1;
    if (!canPreviewAttachment(file) || !file.previewUrl) return act(file, "open");
    const request = ++openRequest;
    try {
      const preview = await attachmentFilePreview(file);
      if (request !== openRequest) return;
      if (preview.previewKind === "none") return act(file, "open");
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      setViewer(openLibraryViewer({ file, preview, origin: origin ?? focused }));
    } catch (error) {
      if (request !== openRequest) return;
      actionToast.error(t("files.storage.openFailed", { name: file.name }), {
        description: errorMessage(error, t("files.storage.tryAgain")),
        report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
      });
    }
  }

  function openLinkedPath(path: string): void {
    const current = viewing();
    if (!current) return;
    const request = ++linkRequest;
    const snapshot = folders.snapshot();
    const result = resolveLibraryLink({
      link: path,
      fromFileId: current.file.id,
      files: (storage.state.usage?.files ?? []).filter((file) => file.status === "available"),
      folders: snapshot?.folders ?? [],
      placement: snapshot?.placement ?? {},
      foldersKnown: !foldersLoading(),
      truncated: storage.state.usage?.truncated === true,
    });
    const action = libraryLinkAction(result, current.file.id);
    if (action.kind === "noop") return;
    if (action.kind === "notice") {
      if (action.reason === "ambiguous") {
        actionToast.warning(t("files.library.linkAmbiguous", { name: action.name, count: action.count ?? 0 }));
      } else if (action.reason === "outside") {
        actionToast.warning(t("files.library.linkOutside", { name: action.name }));
      } else if (action.reason === "folders") {
        actionToast.warning(t("files.library.linkFoldersUnavailable"));
      } else if (action.reason === "incomplete") {
        actionToast.warning(t("files.library.linkIncomplete", { name: action.name }));
      } else {
        actionToast.warning(t("files.library.linkMissing", { name: action.name }));
      }
      return;
    }
    void openLinkedFile(action.file, current.file.id, request);
  }

  async function openLinkedFile(file: StoredFileRow, fromFileId: string, request: number): Promise<void> {
    try {
      const preview = await attachmentFilePreview(file);
      const current = viewing();
      if (request !== linkRequest || !current || current.file.id !== fromFileId) return;
      if (preview.previewKind === "none") {
        void act(file, "open");
        return;
      }
      setViewer(openLibraryViewerLinked(viewer(), { file, preview, origin: current.origin }));
    } catch (error) {
      if (request !== linkRequest) return;
      actionToast.error(t("files.storage.openFailed", { name: file.name }), {
        description: errorMessage(error, t("files.storage.tryAgain")),
        report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
      });
    }
  }

  function backViewer(): void {
    linkRequest += 1;
    setViewer(backLibraryViewer(viewer()));
  }

  function closeViewer(): void {
    cancelOpen();
    linkRequest += 1;
    const origin = viewing()?.origin;
    setViewer(closeLibraryViewer<Viewing>());
    flush();
    if (origin?.isConnected) origin.focus({ preventScroll: true });
  }

  return (
    <div class="library-panel">
      <div class="library-panel-content" data-folders={hasFolders()} inert={viewing() !== null}>
        <Show when={props.serverId} keyed>
          {(serverId) => (
            <LibraryPage
              files={storage.state.usage?.files ?? []}
              agents={agents()}
              loading={storage.scanState() === "scanning" && !storage.state.usage}
              error={storage.error()}
              onRetry={() => void storage.refresh(true)}
              canDelete={canDelete()}
              macWindowControls={macWindowControls()}
              onOpen={(file, origin) => void open(file, origin)}
              onAction={act}
              onDeleteFiles={storage.deleteFiles}
              onSaveFiles={storage.saveFiles}
              folders={folders.snapshot()}
              foldersLoading={foldersLoading()}
              onFolderAction={folders.change}
              canOrganize={canOrganize}
              initialCollapsed={readLibraryCollapsedRows(serverId)}
              onCollapsedChange={saveCollapsedRows}
              initialFavorites={readLibraryFavorites(serverId)}
              onFavoritesChange={saveFavorites}
              mediaSource={props.mediaSource}
              pictureUrl={thumbnailUrl}
              opensFiles={props.opensFiles}
              onPlayGame={props.onPlayGame}
            />
          )}
        </Show>
      </div>
      <Show when={viewing()} keyed>
        {(shown) => (
          <LibraryViewer
            viewing={shown}
            agents={agents() ?? []}
            opensFiles={props.opensFiles !== false}
            fromServer={filesFromServer()}
            transfer={viewedTransfer()}
            remoteContent={remoteChatContent.enabled(props.serverId)}
            onAction={act}
            onOpenUrl={props.onOpenUrl}
            onOpenLinkedPath={openLinkedPath}
            onBack={viewer().back.length > 0 ? backViewer : undefined}
            onClose={closeViewer}
          />
        )}
      </Show>
    </div>
  );
}

function LibraryViewer(props: {
  viewing: Viewing;
  agents: AgentProfile[];
  opensFiles: boolean;
  fromServer: boolean;
  transfer: FileTransferProgress | undefined;
  remoteContent: boolean;
  onAction: (file: StoredFileRow, action: StoredFileAction) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onOpenLinkedPath: (path: string) => void;
  onBack?: (() => void) | undefined;
  onClose: () => void;
}) {
  const platform = usePlatform();
  const onKeyDown = (event: KeyboardEvent) => {
    if (escapeClosesViewer(event)) props.onClose();
  };
  document.addEventListener("keydown", onKeyDown);
  onCleanup(() => document.removeEventListener("keydown", onKeyDown));
  const file = () => props.viewing.file;
  const act = (action: StoredFileAction) => {
    const request = props.onAction(file(), action);
    return props.fromServer ? request : undefined;
  };
  const reveal = () => act("reveal");
  const onReveal = () => (props.opensFiles ? reveal : undefined);
  return (
    <section
      class="library-viewer"
      aria-label={file().name}
      tabindex="-1"
      ref={(element) => requestAnimationFrame(() => element.focus({ preventScroll: true }))}
    >
      <Loading>
        <FilePreviewPanel
          macWindowControls={platform.appInfo()?.platform === "darwin"}
          remoteContent={props.remoteContent}
          preview={props.viewing.preview}
          agents={props.agents}
          sourceUrl={openedAttachmentUrl(file().previewUrl)}
          maxWidth={() => VIEWER_WIDTH}
          onWidthChange={() => undefined}
          onOpenLink={props.onOpenUrl}
          onOpenLibraryFile={props.onOpenLinkedPath}
          onOpenSharedFile={() => undefined}
          allowExternalOpen={props.opensFiles}
          onOpenExternally={() => act("open")}
          onDownload={() => act("download")}
          onReveal={onReveal()}
          onBack={props.onBack}
          transfer={props.transfer}
          onClose={props.onClose}
        />
      </Loading>
    </section>
  );
}
