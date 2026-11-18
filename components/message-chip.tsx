// The side-chat chip beside a message's actions: how many side chats reply to
// this message, and a menu that reopens each of them. Mounts per message but
// shares one keyed RPC read per thread with the panel and other chips.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  experimental_useAppPanel,
  type ExperimentalMessageMetadataProps,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import {
  chatsForMessage,
  openListTab,
  openSideChatTab,
  relativeTime,
  requestOpen,
  useSideChats,
  type SideChat,
} from "@/lib/side-chats";

const itemClass =
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent";

export function MessageChip({ message }: ExperimentalMessageMetadataProps) {
  const { data } = useSideChats(message.threadId);
  const panel = experimental_useAppPanel();
  const chats = chatsForMessage(data?.chats ?? [], message);
  if (chats.length === 0) return null;

  const open = (chat: SideChat) => {
    if (!openSideChatTab(panel, chat, message.threadId)) {
      requestOpen({ kind: "chat", sourceThreadId: message.threadId, chat });
    }
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          title={`${chats.length} side chat${chats.length === 1 ? "" : "s"} on this message`}
          aria-label={`${chats.length} side chat${chats.length === 1 ? "" : "s"} on this message`}
          className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/35 px-1.5 py-px text-[11px] leading-4 text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-foreground data-[state=open]:border-primary/40 data-[state=open]:text-primary"
        >
          <Icon name="SideChat" className="size-3" />
          {chats.length}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={6}
          align="start"
          className="z-50 max-h-96 min-w-64 max-w-80 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <DropdownMenu.Label className="border-b border-border/60 px-2 pb-2 pt-1.5">
            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
              <Icon name="CornerDownRight" className="size-3 shrink-0" />
              Replies to this message
            </span>
            <span className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-foreground">
              {chats[0].anchorText.trim() !== ""
                ? chats[0].anchorText
                : "Side chats from the thread tip"}
            </span>
          </DropdownMenu.Label>
          {chats.map((chat) => (
            <DropdownMenu.Item
              key={chat.threadId}
              className={itemClass}
              onSelect={() => open(chat)}
            >
              <Icon name="SideChat" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-foreground">
                  {chat.title}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {chat.promoted ? "In thread list · " : ""}
                  {relativeTime(chat.updatedAt)}
                </span>
              </span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={itemClass}
            onSelect={() => {
              if (!openListTab(panel)) {
                requestOpen({ kind: "list", sourceThreadId: message.threadId });
              }
            }}
          >
            <Icon name="ListView" className="size-3.5 text-muted-foreground" />
            <span className="text-[13px]">All side chats of this thread</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
