// The "Side chats" list in a thread's side panel: compact groups under their
// source message, a highlighted open chat, and drag-to-sidebar from any row.
import { useState } from "react";
import {
  experimental_useAppPanel,
  useRpc,
  type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../rpc-contract";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import {
  groupChats,
  openSideChatTab,
  requestOpen,
  useCurrentSideChatId,
  useSideChats,
  type SideChat,
} from "@/lib/side-chats";
import { SideChatRow } from "@/components/side-chat-row";

export function SideChatsPanel({ threadId }: ExperimentalThreadTabProps) {
  const { data, isLoading, error, refetch } = useSideChats(threadId);
  const rpc = useRpc<typeof rpcContract>();
  const panel = experimental_useAppPanel();
  const currentChatId = useCurrentSideChatId();
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);

  const open = (
    chat: Pick<SideChat, "threadId" | "title" | "anchorText">,
  ) => {
    if (!openSideChatTab(panel, chat, threadId)) {
      requestOpen({ kind: "chat", sourceThreadId: threadId, chat });
    }
  };

  const create = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const { threadId: chatThreadId } = await rpc.call("create", {
        sourceThreadId: threadId,
      });
      open({ threadId: chatThreadId, title: "Side chat", anchorText: "" });
      refetch();
    } catch (cause) {
      toast.error(
        `Failed to start side chat: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    } finally {
      setCreating(false);
    }
  };

  const toggleGroup = (key: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chats = data?.chats ?? [];
  const live = chats.filter((chat) => !chat.archived);
  const archived = chats.filter((chat) => chat.archived);
  const groups = groupChats(live);

  return (
    <div data-sck-panel="" className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border/50 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">
            Side chats
          </h3>
          <span className="rounded-full bg-muted px-1.5 text-[10px] leading-4 tabular-nums text-muted-foreground">
            {live.length}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1 px-2 text-xs font-medium"
          onClick={() => void create()}
          disabled={creating}
          aria-label="Start a side chat from the thread tip"
        >
          <Icon name={creating ? "Spinner" : "Plus"} className="size-3.5" />
          {creating ? "Starting…" : "New"}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2 pt-1.5">
        {error !== null && error !== undefined ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs leading-5 text-destructive"
          >
            <p className="font-medium">Could not load side chats</p>
            <p className="mt-0.5 text-destructive/85">{error.message}</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2 h-7 px-2 text-xs"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : isLoading && data === undefined ? (
          <div role="status" aria-label="Loading side chats" className="flex flex-col gap-3 px-1 pt-1">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex flex-col gap-1.5">
                <span className="h-3 w-2/5 animate-pulse rounded bg-muted-foreground/10" />
                <span className="h-7 w-full animate-pulse rounded-lg bg-muted/60" />
                <span className="h-7 w-full animate-pulse rounded-lg bg-muted/60" />
              </div>
            ))}
          </div>
        ) : live.length === 0 && archived.length === 0 ? (
          <div className="mx-auto flex max-w-60 flex-col items-center px-3 py-10 text-center">
            <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon name="SideChat" className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">No side chats yet</p>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              Ask about a message without interrupting the main conversation.
            </p>
            <Button size="sm" variant="outline" className="mt-4" onClick={() => void create()}>
              Start a side chat
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {groups.map((group) => {
              const isCollapsed = collapsed.has(group.key);
              return (
                <section key={group.key} className="flex flex-col">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.key)}
                    className="group/header flex w-full items-start gap-1 rounded-md px-1 py-1.5 text-left outline-none hover:bg-accent/45 focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <Icon
                      name="ChevronRight"
                      className={`mt-0.5 size-3 shrink-0 text-muted-foreground/50 transition-transform ${isCollapsed ? "" : "rotate-90"}`}
                    />
                    <Icon
                      name={group.key === "__tip__" ? "SideChat" : "CornerDownRight"}
                      className="mt-0.5 size-3 shrink-0 text-muted-foreground/70"
                    />
                    <span
                      className="line-clamp-2 min-w-0 flex-1 text-[11px] leading-4 text-muted-foreground group-hover/header:text-foreground"
                      title={group.anchorText}
                    >
                      {group.key === "__tip__" ? "From the thread tip" : group.anchorText}
                    </span>
                    <span className="mt-px shrink-0 rounded-full bg-muted/80 px-1.5 text-[10px] leading-4 tabular-nums text-muted-foreground">
                      {group.chats.length}
                    </span>
                  </button>
                  {!isCollapsed ? (
                    <div className="mb-1 flex flex-col gap-0.5 pl-1">
                      {group.chats.map((chat) => (
                        <SideChatRow
                          key={chat.threadId}
                          chat={chat}
                          onOpen={open}
                          active={chat.threadId === currentChatId}
                        />
                      ))}
                    </div>
                  ) : null}
                </section>
              );
            })}

            {archived.length > 0 ? (
              <div className="mt-1 flex flex-col border-t border-border/50 pt-1">
                <button
                  type="button"
                  onClick={() => setArchivedOpen((value) => !value)}
                  aria-expanded={archivedOpen}
                  className="flex items-center gap-1.5 rounded-md px-1 py-1.5 text-left text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent/45 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <Icon
                    name="ChevronRight"
                    className={`size-3 transition-transform ${archivedOpen ? "rotate-90" : ""}`}
                  />
                  <Icon name="Archive" className="size-3 shrink-0" />
                  Archived
                  <span className="ml-auto rounded-full bg-muted px-1.5 text-[10px] leading-4 tabular-nums">
                    {archived.length}
                  </span>
                </button>
                {archivedOpen ? (
                  <div className="flex flex-col gap-0.5 pl-1">
                    {archived.map((chat) => (
                      <SideChatRow
                        key={chat.threadId}
                        chat={chat}
                        onOpen={open}
                        active={chat.threadId === currentChatId}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {live.length > 0 ? (
              <div className="mt-auto flex items-center gap-1.5 px-1.5 pb-1 pt-4 text-[11px] leading-4 text-muted-foreground/75">
                <Icon name="DragDropHorizontal" className="size-3.5 shrink-0" />
                Drag a chat onto a thread, section, or project.
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
