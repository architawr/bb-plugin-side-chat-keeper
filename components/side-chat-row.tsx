// One side-chat row, shared by the thread panel and the global page.
import { experimental_ThreadActionsContextMenu } from "@get-bb/plugin-sdk/app";
import type { PluginThreadActionTarget } from "@get-bb/plugin-sdk/app";

const ThreadActionsContextMenu = experimental_ThreadActionsContextMenu;
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { relativeTime, type SideChat } from "@/lib/side-chats";
import { beginChatDrag, endChatDrag } from "@/lib/chat-drag";
import { PromoteMenu } from "@/components/promote-menu";

export function StatusDot({ status }: { status: string }) {
  const busy = status === "active" || status === "starting" || status === "stopping";
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        busy && "animate-pulse bg-primary",
        status === "error" && "bg-destructive",
        status === "pending" && "bg-muted-foreground",
        status === "idle" && "bg-muted-foreground/40",
        !busy && status !== "error" && status !== "pending" && status !== "idle" &&
          "bg-muted-foreground/40",
      )}
    />
  );
}

function toActionTarget(chat: SideChat): PluginThreadActionTarget {
  return {
    id: chat.threadId,
    projectId: chat.projectId,
    parentThreadId: chat.parentThreadId,
    parentNotifications: "auto",
    archivedAt: chat.archived ? chat.updatedAt : null,
    pinnedAt: null,
    sectionId: chat.sectionId,
    isUnread: false,
    status: chat.status as PluginThreadActionTarget["status"],
    environment: null,
  };
}

export function SideChatRow({
  chat,
  onOpen,
  showSource = false,
  compact = false,
}: {
  chat: SideChat;
  onOpen: (chat: SideChat) => void;
  showSource?: boolean;
  compact?: boolean;
}) {
  const row = (
    <div
      role="button"
      tabIndex={0}
      data-sck-chat-id={chat.threadId}
      data-sck-source-id={chat.sourceThreadId}
      onClick={() => onOpen(chat)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(chat);
        }
      }}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        compact ? "py-1.5" : "py-2",
        chat.archived && "opacity-60",
      )}
    >
      <span
        draggable
        role="button"
        aria-label="Drag to move"
        title="Drag to move between the side panel and the thread list"
        onDragStart={(event) => beginChatDrag(event, chat)}
        onDragEnd={endChatDrag}
        onClick={(event) => event.stopPropagation()}
        className="cursor-grab touch-none px-0.5 text-muted-foreground/60 opacity-0 transition-opacity active:cursor-grabbing group-hover:opacity-100"
      >
        <Icon name="GripVertical" className="size-3.5" />
      </span>
      <StatusDot status={chat.status} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-foreground">
            {chat.title}
          </span>
          {chat.promoted ? (
            <span className="shrink-0 rounded border border-primary/40 px-1 text-[10px] leading-4 text-primary">
              in list
            </span>
          ) : null}
        </span>
        {!compact ? (
          <span className="block truncate text-[11px] text-muted-foreground">
            {showSource && chat.sourceTitle !== null
              ? `${chat.sourceTitle} · `
              : ""}
            {chat.preview ?? chat.anchorText ?? ""}
            {chat.preview === null && chat.anchorText === "" ? "From thread tip" : ""}
            {" · "}
            {relativeTime(chat.updatedAt)}
          </span>
        ) : null}
      </span>
      <span onClick={(event) => event.stopPropagation()} className="shrink-0">
        <PromoteMenu chat={chat}>
          <button
            type="button"
            aria-label={`Actions for ${chat.title}`}
            className="rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100"
          >
            <Icon name="MoreHorizontal" className="size-4" />
          </button>
        </PromoteMenu>
      </span>
    </div>
  );
  return (
    <ThreadActionsContextMenu thread={toActionTarget(chat)}>
      {row}
    </ThreadActionsContextMenu>
  );
}