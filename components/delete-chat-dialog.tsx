// Confirm-and-delete for one side chat. Deleting a fork removes its thread and
// messages for good, so it asks first and never offers Undo.
import { useState, type ReactNode } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract, SideChat } from "../rpc-contract";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

export function DeleteChatDialog({
  chat,
  children,
}: {
  chat: Pick<SideChat, "threadId" | "title" | "promoted">;
  children: ReactNode;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await rpc.call("deleteChat", { threadId: chat.threadId });
      setOpen(false);
      toast.success("Side chat deleted");
    } catch (cause) {
      toast.error(
        `Delete failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !deleting && setOpen(next)}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <Icon name="Trash2" className="size-4" />
            </span>
            Delete this side chat?
          </DialogTitle>
          <DialogDescription className="space-y-2 pt-1">
            <span className="block truncate font-medium text-foreground">
              {chat.title}
            </span>
            <span className="block">
              The conversation, its messages, and any replies below it are removed
              for good. This cannot be undone.
              {chat.promoted ? " It also disappears from the thread list." : ""}
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void remove()} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
