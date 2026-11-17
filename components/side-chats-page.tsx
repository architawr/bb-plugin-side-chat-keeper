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
import { DropTargets } from "@/components/drop-targets";

function useOpenChat() {
  const navigate = useBbNavigate();
  return (chat: SideChat) => {
    navigate.toThread(chat.sourceThreadId);
    requestOpen({ kind: "chat", sourceThreadId: chat.sourceThreadId, chat });
  };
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

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-3xl space-y-4 px-4 pb-4 pt-3 md:px-5 md:pt-4">
        <p className="text-sm text-muted-foreground">
          Every side chat across your projects. Click one to reopen it beside its
          source thread — even if its tab was closed long ago.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search side chats…"
            aria-label="Search side chats"
            className="max-w-64"
          />
          <select
            value={projectId ?? ""}
            onChange={(event) => setProjectId(event.target.value === "" ? null : event.target.value)}
            aria-label="Filter by project"
            className="h-9 rounded-md border border-border bg-card px-2 text-sm text-foreground"
          >
            <option value="">All projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              className="size-3.5 accent-[var(--primary)]"
            />
            Archived
          </label>
        </div>
        {error !== null && error !== undefined ? (
          <div role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
            {error.message}
            <button type="button" onClick={() => void refetch()} className="ml-2 underline">
              Retry
            </button>
          </div>
        ) : isLoading && data === undefined ? (
          <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            Loading side chats…
          </div>
        ) : chats.length === 0 ? (
          <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            <Icon name="SideChat" className="mx-auto mb-2 size-5" />
            No side chats{query.trim() !== "" ? " match your search" : " yet"}.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {chats.map((chat) => (
              <SideChatRow key={chat.threadId} chat={chat} onOpen={open} showSource />
            ))}
          </div>
        )}
      </div>
      <DropTargets onMoved={() => void refetch()} />
    </div>
  );
}

/** The same list in the sidebar while the page route is active. */
export function SideChatsSidebar(_props: PluginNavPanelProps) {
  const { data } = useAllSideChats(null, true);
  const open = useOpenChat();
  const chats = data?.chats ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-y-auto p-2">
      <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Side chats ({chats.filter((chat) => !chat.archived).length})
      </div>
      {chats.map((chat) => (
        <SideChatRow key={chat.threadId} chat={chat} onOpen={open} compact />
      ))}
    </div>
  );
}