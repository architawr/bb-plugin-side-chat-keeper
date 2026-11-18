// The "move between side panel and thread list" menu, shared by every row
// and the chat tab header. Radix dropdown is runtime-shimmed to the host copy.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { ReactNode } from "react";
import type { rpcContract, SideChat } from "../rpc-contract";
import { Icon } from "@/components/ui/icon";

type PromoteChat = Pick<
  SideChat,
  "threadId" | "title" | "promoted" | "sourceThreadId" | "parentThreadId"
>;

export function PromoteMenu({
  chat,
  children,
  align = "end",
}: {
  chat: PromoteChat;
  children: ReactNode;
  align?: "start" | "center" | "end";
}) {
  const rpc = useRpc<typeof rpcContract>();

  const run = async (action: "root" | "child" | "demote") => {
    try {
      if (action === "demote") {
        const previousParent = chat.parentThreadId;
        await rpc.call("demote", { threadId: chat.threadId });
        toast.success("Returned to side chats", {
          action: {
            label: "Undo",
            onClick: () => {
              rpc
                .call("promote", {
                  threadId: chat.threadId,
                  mode: previousParent !== null ? "child" : "root",
                  ...(previousParent !== null ? { parentThreadId: previousParent } : {}),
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
                rpc
                  .call("demote", { threadId: chat.threadId })
                  .catch((cause) => toast.error(String(cause)));
              },
            },
          },
        );
      }
    } catch (cause) {
      toast.error(
        `Move failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-56 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {chat.promoted ? (
            <DropdownMenu.Item
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent"
              onSelect={() => void run("demote")}
            >
              <Icon name="SideChat" className="size-4" />
              Return to side chats
            </DropdownMenu.Item>
          ) : (
            <>
              <DropdownMenu.Label className="px-2 py-1 text-xs text-muted-foreground">
                Move to thread list
              </DropdownMenu.Label>
              <DropdownMenu.Item
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent"
                onSelect={() => void run("root")}
              >
                <Icon name="ListView" className="size-4" />
                As a standalone thread
              </DropdownMenu.Item>
              <DropdownMenu.Item
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent"
                onSelect={() => void run("child")}
              >
                <Icon name="CornerDownRight" className="size-4" />
                Under the source thread
              </DropdownMenu.Item>
            </>
          )}
          <DropdownMenu.Label className="mt-1 border-t border-border px-2 pb-1 pt-1.5 text-[11px] leading-4 text-muted-foreground">
            Stays linked to its source: archiving the source archives this chat.
          </DropdownMenu.Label>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}