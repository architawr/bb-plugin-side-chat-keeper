// One side-chat row, shared by the thread panel, the global page, and the
// page's sidebar. The whole row is the drag handle: press and move to carry the
// chat onto the real thread sidebar.
import { experimental_ThreadActionsContextMenu } from "@get-bb/plugin-sdk/app";
import type { PluginThreadActionTarget } from "@get-bb/plugin-sdk/app";

const ThreadActionsContextMenu = experimental_ThreadActionsContextMenu;
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { relativeTime, type SideChat } from "@/lib/side-chats";
import { beginChatDrag, useIsChatDragging } from "@/lib/chat-drag";
import { PromoteMenu } from "@/components/promote-menu";
import { DeleteChatDialog } from "@/components/delete-chat-dialog";
import type { rpcContract } from "../rpc-contract";

export function StatusDot({ status }: { status: string }) {
  const busy = status === "active" || status === "starting" || status === "stopping";
  return (
    <span
      aria-hidden
      title={status}
      className={cn(
        "mt-1.5 size-1.5 shrink-0 rounded-full",
        busy && "animate-pulse bg-primary",
        status === "error" && "bg-destructive",
        status === "pending" && "bg-muted-foreground",
        (status === "idle" || (!busy && status !== "error" && status !== "pending")) &&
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
        "flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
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
  const archive = useArchiveChat();
  const dragging = useIsChatDragging(chat.threadId);
  const meta =
    showSource && chat.sourceTitle !== null
      ? chat.sourceTitle
      : compact
        ? ""
        : (chat.preview ?? "").replace(/\s+/g, " ").trim();

  const row = (
    <div
      role="button"
      tabIndex={0}
      data-sck-chat-id={chat.threadId}
      data-sck-source-id={chat.sourceThreadId}
      onPointerDown={(event) => beginChatDrag(event, chat)}
      onClick={() => onOpen(chat)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(chat);
        }
      }}
      className={cn(
        "group/row group relative flex w-full cursor-pointer touch-pan-y items-start gap-2 rounded-lg py-1.5 pl-2 pr-1.5 text-left outline-none transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring",
        chat.archived && "opacity-70",
        dragging && "opacity-40",
      )}
    >
      <StatusDot status={chat.status} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[13px] font-medium leading-5 text-foreground">
            {chat.title}
          </span>
          {chat.promoted ? (
            <span className="shrink-0 rounded-full bg-primary/10 px-1.5 text-[10px] font-medium leading-4 text-primary ring-1 ring-inset ring-primary/25">
              In list
            </span>
          ) : null}
        </span>
        {!compact ? (
          <span className="mt-0.5 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
            {meta !== "" ? (
              <>
                <span className="truncate">{meta}</span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <span className="shrink-0">{relativeTime(chat.updatedAt)}</span>
          </span>
        ) : null}
      </span>
      <span
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-background/90 px-0.5 py-0.5 shadow-sm ring-1 ring-border/60 backdrop-blur transition-opacity",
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
