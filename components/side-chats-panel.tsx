// The fixed "Side chats" tab in a thread's side panel: every side chat of the
// thread, grouped by the message it replies to, reopenable after closing.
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
import { DropTargets } from "@/components/drop-targets";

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
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          Side chats
          {live.length > 0 ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {live.length}
            </span>
          ) : null}
        </h3>
        <Button size="sm" variant="outline" onClick={() => void create()} disabled={creating}>
          <Icon name="Plus" className="size-3.5" />
          New
        </Button>
      </div>

      {error !== null && error !== undefined ? (
        <div role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {error.message}
          <Button size="sm" variant="outline" className="ml-2" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : isLoading && data === undefined ? (
        <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          Loading side chats…
        </div>
      ) : live.length === 0 && archived.length === 0 ? (
        <div role="status" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          <Icon name="SideChat" className="mx-auto mb-2 size-5" />
          No side chats yet. Use <span className="font-medium text-foreground">Reply in side chat</span> on
          any message, or start one from the thread tip with New.
        </div>
      ) : (
        <>
          {groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-1.5">
              {group.key === "__tip__" ? (
                <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  From thread tip
                </div>
              ) : (
                <div className="mt-1 flex items-start gap-1 border-l-2 border-border pl-2 text-[11px] leading-4 text-muted-foreground">
                  <Icon name="CornerDownRight" className="mt-0.5 size-3 shrink-0" />
                  <span className="line-clamp-2">{group.anchorText}</span>
                </div>
              )}
              {group.chats.map((chat) => (
                <SideChatRow key={chat.threadId} chat={chat} onOpen={open} />
              ))}
            </div>
          ))}
          {archived.length > 0 ? (
            <div className="mt-1 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setArchivedOpen((value) => !value)}
                className="flex items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
              >
                <Icon name={archivedOpen ? "ChevronDown" : "ChevronRight"} className="size-3" />
                Archived ({archived.length})
              </button>
              {archivedOpen
                ? archived.map((chat) => (
                    <SideChatRow key={chat.threadId} chat={chat} onOpen={open} />
                  ))
                : null}
            </div>
          ) : null}
        </>
      )}
      <DropTargets onMoved={() => void refetch()} />
    </div>
  );
}