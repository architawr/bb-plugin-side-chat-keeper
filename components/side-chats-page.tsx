// The global Side chats page (navPanel) and its sidebar list variant.
import { useMemo, useState } from "react";
import {
  experimental_useSidebarThreads,
  useBbNavigate,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  requestOpen,
  useAllSideChats,
  type SideChat,
} from "@/lib/side-chats";
import { SideChatRow } from "@/components/side-chat-row";
import { cn } from "@/lib/utils";

function useOpenChat() {
  const navigate = useBbNavigate();
  return (chat: SideChat) => {
    navigate.toThread(chat.sourceThreadId);
    requestOpen({ kind: "chat", sourceThreadId: chat.sourceThreadId, chat });
  };
}

interface SourceGroup {
  key: string;
  title: string;
  chats: SideChat[];
}

/** One section per source thread keeps the global list scannable. */
function groupBySource(chats: readonly SideChat[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const chat of chats) {
    let group = groups.get(chat.sourceThreadId);
    if (group === undefined) {
      group = {
        key: chat.sourceThreadId,
        title: chat.sourceTitle ?? chat.sourceThreadId,
        chats: [],
      };
      groups.set(chat.sourceThreadId, group);
    }
    group.chats.push(chat);
  }
  return [...groups.values()].sort(
    (a, b) => (b.chats[0]?.updatedAt ?? 0) - (a.chats[0]?.updatedAt ?? 0),
  );
}

export function SideChatsPage(_props: PluginNavPanelProps) {
  const { projects } = experimental_useSidebarThreads();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState("");
  const { data, isLoading, error, refetch } = useAllSideChats(projectId, includeArchived);
  const open = useOpenChat();

  const chats = useMemo(() => {
    const all = data?.chats ?? [];
    const needle = query.trim().toLowerCase();
    if (needle === "") return all;
    return all.filter((chat) =>
      [chat.title, chat.preview ?? "", chat.anchorText, chat.sourceTitle ?? ""]
        .join("\n")
        .toLowerCase()
        .includes(needle),
    );
  }, [data, query]);

  const groups = groupBySource(chats);
  const liveCount = chats.filter((chat) => !chat.archived).length;

  return (
    <div data-sck-panel="" className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-3xl px-4 pb-6 pt-4 md:px-6">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-baseline gap-2 text-lg font-semibold tracking-tight text-foreground">
              Side chats
              <span className="rounded-full bg-muted px-2 text-xs font-normal leading-5 tabular-nums text-muted-foreground">
                {liveCount}
              </span>
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Reopen a closed chat, or drag one onto a thread or section in the sidebar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Icon
                name="Search"
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                aria-label="Search side chats"
                className="h-8 w-48 pl-7 text-xs"
              />
            </div>
            <select
              value={projectId ?? ""}
              onChange={(event) =>
                setProjectId(event.target.value === "" ? null : event.target.value)
              }
              aria-label="Filter by project"
              className="h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:text-foreground">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(event) => setIncludeArchived(event.target.checked)}
                className="size-3.5 accent-[var(--primary)]"
              />
              Archived
            </label>
          </div>
        </header>

        {error !== null && error !== undefined ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {error.message}
            <button
              type="button"
              onClick={() => void refetch()}
              className="ml-2 underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        ) : isLoading && data === undefined ? (
          <div role="status" className="flex flex-col gap-2 px-1">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-9 animate-pulse rounded-lg bg-muted/60" />
            ))}
          </div>
        ) : chats.length === 0 ? (
          <div className="mx-auto mt-10 flex max-w-72 flex-col items-center text-center">
            <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon name="SideChat" className="size-5" />
            </span>
            <p className="text-sm font-medium text-foreground">
              No side chats{query.trim() !== "" ? " match your search" : " yet"}
            </p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Start one with <span className="font-medium text-foreground">Reply in side chat</span> on
              any message.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {groups.map((group) => (
              <section key={group.key} className="rounded-xl border border-border/70 bg-card/40 p-1.5">
                <header className="flex items-center gap-1.5 px-1.5 py-1">
                  <Icon name="SideChat" className="size-3 shrink-0 text-muted-foreground/60" />
                  <span className="truncate text-[11px] font-medium text-muted-foreground">
                    {group.title}
                  </span>
                  <span className="ml-auto shrink-0 tabular-nums text-[11px] text-muted-foreground/70">
                    {group.chats.length}
                  </span>
                </header>
                <div className="flex flex-col gap-0.5">
                  {group.chats.map((chat) => (
                    <SideChatRow key={chat.threadId} chat={chat} onOpen={open} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The same list in the sidebar while the page route is active. */
export function SideChatsSidebar(_props: PluginNavPanelProps) {
  const { data } = useAllSideChats(null, true);
  const open = useOpenChat();
  const chats = data?.chats ?? [];
  const live = chats.filter((chat) => !chat.archived);
  return (
    <div data-sck-panel="" className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
      <div className="flex items-center gap-1.5 px-1 pb-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Side chats
        </span>
        <span className="rounded-full bg-muted px-1.5 text-[10px] leading-4 tabular-nums text-muted-foreground">
          {live.length}
        </span>
      </div>
      <div className={cn("flex flex-col gap-0.5", live.length === 0 && "px-1")}>
        {live.length === 0 ? (
          <p className="py-2 text-[11px] leading-4 text-muted-foreground/70">
            No side chats yet.
          </p>
        ) : (
          live.map((chat) => (
            <SideChatRow key={chat.threadId} chat={chat} onOpen={open} compact />
          ))
        )}
      </div>
    </div>
  );
}
