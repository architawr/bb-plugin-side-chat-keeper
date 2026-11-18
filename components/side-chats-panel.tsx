// The "Side chats" tab in a thread's side panel: every side chat of the
// thread, grouped by the message it replies to, reopenable after closing, and
// draggable onto the real thread sidebar.
import { useState } from "react";
import {
  experimental_useAppPanel,
  useRpc,
  type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import {
  groupChats,
  openSideChatTab,
  requestOpen,
  useSideChats,
  type SideChat,
} from "@/lib/side-chats";
import type { rpcContract } from "../rpc-contract";
import { SideChatRow } from "@/components/side-chat-row";
import { cn } from "@/lib/utils";

export function SideChatsPanel({ threadId }: ExperimentalThreadTabProps) {
  const { data, isLoading, error, refetch } = useSideChats(threadId);
  const rpc = useRpc<typeof rpcContract>();
  const panel = experimental_useAppPanel();
  const [archivedOpen, setArchivedOpen] = useState(false);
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
        `Failed to start side chat: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    } finally {
      setCreating(false);
    }
  };

  const chats = data?.chats ?? [];
  const live = chats.filter((chat) => !chat.archived);
  const archived = chats.filter((chat) => chat.archived);
  const groups = groupChats(live);

  return (
    <div data-sck-panel="" className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 px-3 pb-1.5 pt-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h3 className="truncate text-[13px] font-semibold tracking-tight text-foreground">
            Side chats
          </h3>
          {live.length > 0 ? (
            <span className="rounded-full bg-muted px-1.5 text-[11px] leading-4 tabular-nums text-muted-foreground">
              {live.length}
            </span>
          ) : null}
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => void create()}
          disabled={creating}
        >
          <Icon
            name={creating ? "Loading" : "Plus"}
            className={cn("size-3.5", creating && "animate-spin")}
          />
          New
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {error !== null && error !== undefined ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
          >
            {error.message}
            <Button
              size="sm"
              variant="outline"
              className="ml-2 h-6 px-2 text-xs"
              onClick={() => void refetch()}
            >
              Retry
            </Button>
          </div>
        ) : isLoading && data === undefined ? (
          <div role="status" aria-label="Loading side chats" className="flex flex-col gap-2 px-1 pt-1">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-muted-foreground/20" />
                <span className="h-3 flex-1 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : live.length === 0 && archived.length === 0 ? (
          <div className="mx-auto mt-6 flex max-w-60 flex-col items-center text-center">
            <span className="mb-3 flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon name="SideChat" className="size-4" />
            </span>
            <p className="text-sm font-medium text-foreground">No side chats yet</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Reply in side chat from any message, or start one from the thread tip.
            </p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => void create()}>
              Start one
            </Button>
          </div>
        ) : (
          <>
            {groups.map((group) => (
              <section key={group.key} className="flex flex-col">
                <div className="flex items-start gap-1.5 px-1 py-1">
                  <Icon
                    name={group.key === "__tip__" ? "SideChat" : "CornerDownRight"}
                    className="mt-0.5 size-3 shrink-0 text-muted-foreground/60"
                  />
                  <p className="line-clamp-2 text-[11px] leading-4 text-muted-foreground">
                    {group.key === "__tip__"
                      ? "From the thread tip"
                      : group.anchorText}
                  </p>
                </div>
                <div className="flex flex-col gap-0.5">
                  {group.chats.map((chat) => (
                    <SideChatRow key={chat.threadId} chat={chat} onOpen={open} />
                  ))}
                </div>
              </section>
            ))}

            {archived.length > 0 ? (
              <div className="mt-1 flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => setArchivedOpen((value) => !value)}
                  className="flex items-center gap-1 rounded-md px-1 py-1 text-left text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <Icon
                    name={archivedOpen ? "ChevronDown" : "ChevronRight"}
                    className="size-3"
                  />
                  Archived
                  <span className="tabular-nums text-muted-foreground/70">
                    {archived.length}
                  </span>
                </button>
                {archivedOpen
                  ? archived.map((chat) => (
                      <SideChatRow key={chat.threadId} chat={chat} onOpen={open} />
                    ))
                  : null}
              </div>
            ) : null}

            {live.length > 0 ? (
              <p className="mt-auto px-1 pb-1 pt-2 text-[11px] leading-4 text-muted-foreground/70">
                Drag a chat onto a thread, section, or project in the sidebar.
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
