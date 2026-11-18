// The drag ghost. Mounted once per app window as an app overlay, so a drag
// keeps its chip even when the row that started it unmounts (a refetch, a
// route change) and the drop itself no longer needs a per-panel overlay.
import { useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../rpc-contract";
import {
  describeTarget,
  setChatDropHandler,
  useChatDrag,
  type DraggedChat,
  type DropTarget,
} from "@/lib/chat-drag";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

export function ChatDragOverlay() {
  const drag = useChatDrag();
  const rpc = useRpc<typeof rpcContract>();
  const scope = usePortalScopeProps();

  const apply = useCallback(
    async (chat: DraggedChat, target: DropTarget) => {
      const previous = {
        parentThreadId: chat.parentThreadId,
        sectionId: chat.sectionId,
        promoted: chat.promoted,
      };
      const restore = () => {
        if (previous.promoted) {
          void rpc
            .call("promote", {
              threadId: chat.threadId,
              mode: previous.parentThreadId !== null ? "child" : "root",
              ...(previous.parentThreadId !== null
                ? { parentThreadId: previous.parentThreadId }
                : {}),
              ...(previous.sectionId !== null ? { sectionId: previous.sectionId } : {}),
            })
            .catch((cause) => toast.error(String(cause)));
        } else {
          void rpc
            .call("demote", { threadId: chat.threadId })
            .catch((cause) => toast.error(String(cause)));
        }
      };
      try {
        if (target.kind === "panel") {
          await rpc.call("demote", { threadId: chat.threadId });
          toast.success("Returned to side chats", {
            action: { label: "Undo", onClick: restore },
          });
          return;
        }
        if (target.kind === "thread") {
          await rpc.call("promote", {
            threadId: chat.threadId,
            mode: "child",
            parentThreadId: target.threadId,
          });
          toast.success(`Moved under “${target.label}”`, {
            action: { label: "Undo", onClick: restore },
          });
          return;
        }
        if (target.kind === "section") {
          await rpc.call("promote", {
            threadId: chat.threadId,
            mode: "root",
            sectionId: target.sectionId,
          });
          toast.success(`Filed in “${target.label}”`, {
            action: { label: "Undo", onClick: restore },
          });
          return;
        }
        await rpc.call("promote", { threadId: chat.threadId, mode: "root" });
        toast.success(`Moved to “${target.label}”`, {
          action: { label: "Undo", onClick: restore },
        });
      } catch (cause) {
        toast.error(
          `Move failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    },
    [rpc],
  );

  useEffect(() => setChatDropHandler((chat, target) => void apply(chat, target)), [apply]);

  if (drag === null) return null;
  const left = Math.min(drag.x + 14, window.innerWidth - 280);
  const top = Math.min(drag.y + 16, window.innerHeight - 64);
  return createPortal(
    <div
      {...scope}
      aria-hidden="true"
      className="pointer-events-none fixed z-[90] flex max-w-72 flex-col items-start gap-1"
      style={{ left, top }}
    >
      <div className="flex max-w-72 items-center gap-1.5 rounded-md border border-border bg-popover/95 px-2 py-1 text-[12px] font-medium text-popover-foreground shadow-lg backdrop-blur">
        <Icon name="SideChat" className="size-3.5 shrink-0 text-primary" />
        <span className="truncate">{drag.chat.title}</span>
      </div>
      <div
        className={cn(
          "max-w-72 truncate rounded bg-background/90 px-1.5 py-0.5 text-[11px] leading-4 shadow-sm backdrop-blur",
          drag.valid ? "text-muted-foreground" : "text-destructive",
        )}
      >
        {describeTarget(drag)}
      </div>
    </div>,
    document.body,
  );
}
