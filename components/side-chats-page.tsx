// The global Side chats page (navPanel) and its sidebar list variant.
import { useMemo, useState } from "react";
import {
  experimental_useSidebarThreads,
  useBbNavigate,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  requestOpen,
  useAllSideChats,
  useCurrentSideChatId,
  type SideChat,
} from "@/lib/side-chats";
import { SideChatRow } from "@/components/side-chat-row";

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

function SourceHeader({
  group,
  onOpenSource,
}: {
  group: SourceGroup;
  onOpenSource: (sourceThreadId: string) => void;
}) {
  return (
    <header className="flex items-center gap-1.5 px-2 py-1.5">
      <Icon name="CornerDownRight" className="size-3.5 shrink-0 text-muted-foreground/70" />
      <button
        type="button"
        title={`Open ${group.title}`}
        onClick={() => onOpenSource(group.key)}
        className="min-w-0 flex-1 truncate rounded text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      >
        {group.title}
      </button>
      <span className="rounded-full bg-muted px-1.5 text-[10px] leading-4 tabular-nums text-muted-foreground">
        {group.chats.length}
      </span>
      <button
        type="button"
        title={`Open ${group.title}`}
        aria-label={`Open source thread ${group.title}`}
        onClick={() => onOpenSource(group.key)}
        className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Icon name="ArrowUpRight" className="size-3" />
      </button>
    </header>
  );
}

export function SideChatsPage(_props: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const { projects } = experimental_useSidebarThreads();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState("");
  const { data, isLoading, error, refetch } = useAllSideChats(projectId, includeArchived);
  const open = useOpenChat();
  const currentChatId = useCurrentSideChatId();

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
  const archivedCount = chats.length - liveCount;
  const hasFilters = query.trim() !== "" || projectId !== null;

  const clearFilters = () => {
    setQuery("");
    setProjectId(null);
    setIncludeArchived(false);
  };
  const openSource = (sourceThreadId: string) => navigate.toThread(sourceThreadId);

  return (
    <div data-sck-panel="" className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-4xl px-4 pb-8 pt-6 md:px-6">
        <header className="mb-5">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground">
            Side chats
            <span className="rounded-full bg-primary/10 px-2 text-xs font-medium leading-5 tabular-nums text-primary">
              {liveCount}
            </span>
            {archivedCount > 0 ? (
              <span className="text-xs font-normal text-muted-foreground">
                + {archivedCount} archived
              </span>
            ) : null}
          </h1>
          <p className="mt-1 text-sm leading-5 text-muted-foreground">
            Reopen a closed conversation beside its source thread, or drag it into the thread list.
          </p>
        </header>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Icon
              name="Search"
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search titles or messages"
              aria-label="Search side chats"
              className="h-8 min-w-44 pl-8 pr-7 text-xs"
            />
            {query !== "" ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Icon name="X" className="size-3" />
              </button>
            ) : null}
          </div>
          <select
            value={projectId ?? ""}
            onChange={(event) =>
              setProjectId(event.target.value === "" ? null : event.target.value)
            }
            aria-label="Filter by project"
            className="h-8 max-w-52 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="">All projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <Button
            variant={includeArchived ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={includeArchived}
            className="h-8 gap-1.5 px-2 text-xs"
            onClick={() => setIncludeArchived((value) => !value)}
          >
            <Icon name="Archive" className="size-3.5" />
            Show archived
          </Button>
        </div>

        {error !== null && error !== undefined ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <p className="font-medium">Could not load side chats</p>
            <p className="mt-1 text-destructive/85">{error.message}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : isLoading && data === undefined ? (
          <div role="status" className="flex flex-col gap-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="rounded-xl border border-border/50 p-2">
                <span className="block h-3 w-1/3 animate-pulse rounded bg-muted-foreground/10" />
                <div className="mt-3 flex flex-col gap-2">
                  <span className="h-9 animate-pulse rounded-lg bg-muted/50" />
                  <span className="h-9 animate-pulse rounded-lg bg-muted/50" />
                </div>
              </div>
            ))}
          </div>
        ) : chats.length === 0 ? (
          <div className="mx-auto flex max-w-72 flex-col items-center px-4 py-14 text-center">
            <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon name={hasFilters ? "Search" : "SideChat"} className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">
              {hasFilters ? "No matching side chats" : "No side chats yet"}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {hasFilters
                ? "Try another search or clear the active filters."
                : "Start one with Reply in side chat on any message. It will always be listed here."}
            </p>
            {hasFilters ? (
              <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {groups.map((group) => (
              <section key={group.key} className="rounded-xl border border-border/60 bg-popover/35 p-1">
                <SourceHeader group={group} onOpenSource={openSource} />
                <div className="flex flex-col gap-0.5">
                  {group.chats.map((chat) => (
                    <SideChatRow
                      key={chat.threadId}
                      chat={chat}
                      onOpen={open}
                      active={chat.threadId === currentChatId}
                    />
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

/** Grouped accounts in the sidebar so two same-titled chats stay distinguishable. */
export function SideChatsSidebar(_props: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const { data } = useAllSideChats(null, false);
  const open = useOpenChat();
  const currentChatId = useCurrentSideChatId();
  const chats = data?.chats ?? [];
  const groups = groupBySource(chats);
  const count = chats.length;

  return (
    <div data-sck-panel="" className="flex h-full min-h-0 flex-col overflow-y-auto px-2 pb-3">
      <div className="flex items-center gap-1.5 border-b border-border/50 px-1 py-2">
        <Icon name="SideChat" className="size-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold text-foreground">Side chats</span>
        <span className="ml-auto rounded-full bg-muted px-1.5 text-[10px] leading-4 tabular-nums text-muted-foreground">
          {count}
        </span>
      </div>
      {chats.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-1 py-5 text-center">
          <Icon name="SideChat" className="size-4 self-center text-muted-foreground/70" />
          <p className="self-center text-[11px] leading-4 text-muted-foreground">
            No side chats yet. Replies started from a message appear here.
          </p>
        </div>
      ) : (
        <div className="mt-1 flex flex-col gap-1.5">
          {groups.map((group) => (
            <section key={group.key}>
              <SourceHeader
                group={group}
                onOpenSource={(sourceThreadId) => navigate.toThread(sourceThreadId)}
              />
              <div className="flex flex-col gap-0.5">
                {group.chats.map((chat) => (
                  <SideChatRow
                    key={chat.threadId}
                    chat={chat}
                    onOpen={open}
                    compact
                    active={chat.threadId === currentChatId}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
