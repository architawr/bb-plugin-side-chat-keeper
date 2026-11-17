// Drop targets shown while a side-chat row is dragged: move the chat into the
// thread list (standalone or under its source thread), or back to the panel.
import { createPortal } from "react-dom";
import { useEffect } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../rpc-contract";
import { endChatDrag, useDraggedChat, type DraggedChat } from "@/lib/chat-drag";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

function Target({
  icon,
  label,
  hint,
  tone = "default",
  onDrop,
}: {
  icon: "List" | "CornerDownRight" | "SideChat";
  label: string;
  hint: string;
  tone?: "default" | "primary";
  onDrop: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onDrop}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className={cn(
        "flex min-w-40 flex-1 flex-col items-start gap-0.5 rounded-xl border border-dashed px-3 py-2 text-left transition-colors",
        tone === "primary"
          ? "border-primary/60 bg-primary/10 hover:bg-primary/20"
          : "border-border bg-card hover:bg-accent",
      )}
    >
      <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
        <Icon name={icon} className="size-3.5" />
        {label}
      </span>
      <span className="text-[11px] leading-4 text-muted-foreground">{hint}</span>
    </button>
  );
}

export function DropTargets({ onMoved }: { onMoved?: () => void }) {
  const dragged = useDraggedChat();
  const rpc = useRpc<typeof rpcContract>();
  const scope = usePortalScopeProps();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") endChatDrag();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  if (dragged === null) return null;

  const run = async (chat: DraggedChat, action: "root" | "child" | "demote") => {
    const previousParent = chat.parentThreadId;
    try {
      if (action === "demote") {
        await rpc.call("demote", { threadId: chat.threadId });
        toast.success("Returned to side chats", {
          action: {
            label: "Undo",
            onClick: () => {
              void rpc
                .call("promote", {
                  threadId: chat.threadId,
                  mode: previousParent !== null ? "child" : "root",
                  ...(previousParent !== null
                    ? { parentThreadId: previousParent }
                    : {}),
                })
                .catch((cause) => toast.error(String(cause)));
            },
          },
        });
      } else {
        await rpc.call("promote", {
          threadId: chat.threadId,
          mode: action,
          ...(action === "child" ? { parentThreadId: chat.sourceThreadId } : {}),
        });
        toast.success(
          action === "child"
            ? "Moved under the source thread"
            : "Moved to the thread list",
          {
            action: {
              label: "Undo",
              onClick: () => {
                void rpc
                  .call("demote", { threadId: chat.threadId })
                  .catch((cause) => toast.error(String(cause)));
              },
            },
          },
        );
      }
      onMoved?.();
    } catch (cause) {
      toast.error(
        `Move failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    } finally {
      endChatDrag();
    }
  };

  return createPortal(
    <div
      {...scope}
      className="pointer-events-none fixed inset-x-0 bottom-8 z-[70] flex justify-center px-4"
    >
      <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2 rounded-2xl border border-border bg-popover/95 p-3 shadow-2xl backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-medium text-muted-foreground">
            Moving “{dragged.title}”
          </span>
          <button
            type="button"
            onClick={endChatDrag}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Cancel move"
          >
            <Icon name="X" className="size-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {dragged.promoted ? (
            <Target
              icon="SideChat"
              label="Side panel"
              hint="Return to side chats"
              tone="primary"
              onDrop={() => void run(dragged, "demote")}
            />
          ) : (
            <>
              <Target
                icon="List"
                label="Thread list"
                hint="As a standalone thread"
                tone="primary"
                onDrop={() => void run(dragged, "root")}
              />
              <Target
                icon="CornerDownRight"
                label="Under source"
                hint={`Child of “${dragged.sourceThreadId}”`}
                onDrop={() => void run(dragged, "child")}
              />
            </>
          )}
        </div>
        <span className="text-[11px] text-muted-foreground">
          Drop on a target, or press Esc to cancel.
        </span>
      </div>
    </div>,
    document.body,
  );
}
