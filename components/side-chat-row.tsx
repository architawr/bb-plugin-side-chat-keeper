// One side-chat row, shared by the thread panel, the global page, and the
// page's sidebar. The whole row is the drag handle: press and move to carry the
// chat onto the real thread sidebar.
import {
  experimental_ThreadActionsContextMenu,
  useRpc,
  type PluginThreadActionTarget,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { ReactNode } from "react";
import type { rpcContract } from "../rpc-contract";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { relativeTime, type SideChat } from "@/lib/side-chats";
import { beginChatDrag, useIsChatDragging } from "@/lib/chat-drag";
import { PromoteMenu } from "@/components/promote-menu";
import { DeleteChatDialog } from "@/components/delete-chat-dialog";

const ThreadActionsContextMenu = experimental_ThreadActionsContextMenu;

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

function RowAction({
  icon,
  label,
  onAct,
  children,
  className,
  ...props
}: {
  icon?: string;
  label: string;
  onAct?: () => void;
  children?: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick?.(event);
        onAct?.();
      }}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
    >
      {children ?? <Icon name={icon ?? "MoreHorizontal"} className="size-3.5" />}
    </button>
  );
}

/** Archive or restore, with the same Undo habit as the move actions. */
export function useArchiveChat() {
  const rpc = useRpc<typeof rpcContract>();
  return (chat: Pick<SideChat, "threadId" | "archived">) => {
    const archived = !chat.archived;
    void (async () => {
      try {
        await rpc.call(archived ? "archive" : "unarchive", { threadId: chat.threadId });
        toast.success(archived ? "Side chat archived" : "Side chat restored", {
          action: {
            label: "Undo",
            onClick: () => {
              void rpc
                .call(archived ? "unarchive" : "archive", { threadId: chat.threadId })
                .catch((cause) => toast.error(String(cause)));
            },
          },
        });
      } catch (cause) {
        toast.error(
          `Archive failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    })();
  };
}

function ChatGlyph({ chat }: { chat: SideChat }) {
  const busy = statusIsBusy(chat.status);
  if (busy || chat.status === "error") {
    return (
      <span
        aria-hidden
        title={chat.status}
        className="mt-[7px] flex size-3.5 items-center justify-center"
      >
        <span
          className={
            chat.status === "error"
              ? "size-1.5 rounded-full bg-destructive"
              : "size-1.5 animate-pulse rounded-full bg-primary"
          }
        />
      </span>
    );
  }
  return (
    <Icon
      name={chat.archived ? "Archive" : "SideChat"}
      className="mt-[7px] size-3.5 shrink-0 text-muted-foreground/65"
    />
  );
}

function statusIsBusy(status: string): boolean {
  return status === "active" || status === "starting" || status === "stopping";
}

export function SideChatRow({
  chat,
  onOpen,
  showSource = false,
  compact = false,
  active = false,
}: {
  chat: SideChat;
  onOpen: (chat: SideChat) => void;
  showSource?: boolean;
  compact?: boolean;
  active?: boolean;
}) {
  const archive = useArchiveChat();
  const dragging = useIsChatDragging(chat.threadId);
  const meta =
    showSource && chat.sourceTitle !== null
      ? chat.sourceTitle
      : (chat.preview ?? "").replace(/\s+/g, " ").trim();

  const row = (
    <div
      data-sck-chat-id={chat.threadId}
      data-sck-source-id={chat.sourceThreadId}
      onPointerDown={(event) => beginChatDrag(event, chat)}
      className={cn(
        "group relative flex w-full touch-pan-y items-start rounded-lg py-1.5 pl-2 pr-2 transition-colors hover:bg-accent/60",
        active && "bg-primary/5 hover:bg-primary/10 ring-1 ring-inset ring-primary/15",
        chat.archived && "opacity-75",
        dragging && "opacity-35",
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(chat)}
        aria-label={`Open ${chat.title}`}
        aria-current={active ? "true" : undefined}
        className="flex min-w-0 flex-1 items-start gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChatGlyph chat={chat} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              title={chat.title}
              className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-foreground"
            >
              {chat.title}
            </span>
            {chat.promoted ? (
              <span className="shrink-0 text-[10px] font-medium leading-4 text-primary">
                In list
              </span>
            ) : null}
            <time className="shrink-0 tabular-nums text-[10px] leading-5 text-muted-foreground/70">
              {relativeTime(chat.updatedAt)}
            </time>
          </span>
          {!compact ? (
            <span
              className="mt-px block truncate text-[11px] leading-4 text-muted-foreground"
              title={meta || undefined}
            >
              {meta || "No messages yet"}
            </span>
          ) : null}
        </span>
      </button>
      <span
        data-sck-drag-ignore=""
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-lg bg-popover/95 px-0.5 py-0.5 shadow-sm ring-1 ring-border/60 backdrop-blur transition-opacity",
          chat.archived
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
        )}
      >
        <RowAction
          icon={chat.archived ? "ArchiveRestore" : "Archive"}
          label={chat.archived ? "Restore side chat" : "Archive side chat"}
          onAct={() => archive(chat)}
        />
        <DeleteChatDialog chat={chat}>
          <RowAction icon="Trash2" label="Delete side chat" />
        </DeleteChatDialog>
        <PromoteMenu chat={chat}>
          <RowAction icon="MoreHorizontal" label={`Move ${chat.title}`} />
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
