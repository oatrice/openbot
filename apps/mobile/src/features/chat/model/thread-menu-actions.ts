export interface ThreadMenuTask {
  id: string;
  title: string;
}

export interface ThreadMenuRead {
  unreadCount: number;
}

export interface ThreadMenuActionInput {
  tasks: readonly ThreadMenuTask[];
  reads: Readonly<Record<string, ThreadMenuRead | undefined>>;
  activeId: string;
  labels: { newThread: string; allThreads: string };
  agentColor?: string | undefined;
}

export interface ThreadMenuRow {
  id: string;
  title: string;
  unread: number;
  active: boolean;
}

const TITLE_LIMIT = 34;

export function truncateThreadTitle(title: string): string {
  if (title.length <= TITLE_LIMIT) return title;
  const cut = title.slice(0, TITLE_LIMIT);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_LIMIT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function buildThreadMenuActions(input: ThreadMenuActionInput): ThreadMenuRow[] {
  return input.tasks.map((task) => ({
    id: task.id,
    title: truncateThreadTitle(task.title),
    unread: input.reads[task.id]?.unreadCount ?? 0,
    active: task.id === input.activeId,
  }));
}
