// The "Side chat" viewer tab: the same compact ThreadChat the bundled plugin
// shows, plus a header with the move-to-thread-list menu. Every open is an
// action tab carrying the fork in its params, so a chat closed long ago
// reopens from the list exactly as it was.
import { useCallback, useState } from "react";
import {
  experimental_useAppPanel,
  Markdown,
  ThreadChat,
  useSdk,
  type ExperimentalThreadActionTabProps,
  type ThreadChatMessageAction,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import {
  openListTab,
  parseChatTabParams,
  useSideChats,
  type SideChat,
} from "@/lib/side-chats";
import { PromoteMenu } from "@/components/promote-menu";
import { DeleteChatDialog } from "@/components/delete-chat-dialog";
import { useArchiveChat } from "@/components/side-chat-row";

function ReplyingTo({ anchorText }: { anchorText: string }) {
  const trimmed = anchorText.trim();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const measureRef = useCallback((node: HTMLDivElement | null) => {
    if (node !== null) setOverflows(node.scrollHeight > node.clientHeight + 1);
  }, []);
  if (trimmed === "") return null;
  return (
    <div className="mx-1 mb-3 rounded-xl border border-border/60 bg-muted/20 px-2 py-2">
      <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
        <Icon name="CornerDownRight" className="size-3" />
        Replying to this message
      </div>
      <div className="relative mt-1">
        <div
          ref={measureRef}
          className={
            expanded
              ? "break-words"
              : "max-h-20 overflow-hidden break-words"
          }
          style={
            overflows && !expanded
              ? { maskImage: "linear-gradient(to bottom, black calc(100% - 1.5rem), transparent)" }
              : undefined
          }
        >
          <Markdown
            content={trimmed}
            className="text-xs leading-5 text-foreground [&_blockquote]:my-1 [&_h1]:mb-1 [&_h1]:mt-0 [&_h1]:text-sm [&_h2]:mb-1 [&_h2]:mt-0 [&_h2]:text-sm [&_h3]:mb-1 [&_h3]:mt-0 [&_h3]:text-xs [&_li]:mb-0 [&_ol]:mb-1 [&_p]:mb-1 [&_ul]:mb-1"
          />
        </div>
      </div>
      {overflows ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 flex items-center gap-0.5 rounded text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Icon name={expanded ? "ChevronsUp" : "ChevronsDown"} className="size-3" />
          {expanded ? "Show less" : "Show full message"}
        </button>
      ) : null}
    </div>
  );
}

const headerActionClass =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function SideChatView({ threadId, params }: ExperimentalThreadActionTabProps) {
  const sdk = useSdk();
  const panel = experimental_useAppPanel();
  const archive = useArchiveChat();
  const parsed = parseChatTabParams(params);
  const { data, isFetching } = useSideChats(parsed?.sourceThreadId ?? threadId);
  const listed = data?.chats.find((chat) => chat.threadId === parsed?.chatThreadId);

  const sendToMain = useCallback(
    async (message: { text: string; threadId: string }) => {
      if (parsed === null) return;
      const text = message.text.trim();
      if (text === "") return;
      try {
        await sdk.threads.send({
          threadId: parsed.sourceThreadId,
          mode: "queue-if-active",
          input: [{ type: "text", text, mentions: [] }],
          senderThreadId: parsed.chatThreadId,
        });
        toast.success("Sent to main thread");
      } catch (cause) {
        toast.error(
          `Failed to send to main thread: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      }
    },
    [sdk, parsed],
  );

  if (parsed === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <Icon name="SideChat" className="size-5" />
        Pick a side chat from the list.
        <Button size="sm" variant="outline" onClick={() => openListTab(panel)}>
          Open list
        </Button>
      </div>
    );
  }

  if (data !== undefined && !isFetching && listed === undefined) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <Icon name="Trash2" className="size-5" />
        This side chat is no longer available.
        <Button size="sm" variant="outline" onClick={() => openListTab(panel)}>
          Open list
        </Button>
      </div>
    );
  }

  const chat: Pick<
    SideChat,
    | "threadId"
    | "title"
    | "promoted"
    | "archived"
    | "sourceThreadId"
    | "parentThreadId"
  > = listed ?? {
    threadId: parsed.chatThreadId,
    title: parsed.title,
    promoted: false,
    archived: false,
    sourceThreadId: parsed.sourceThreadId,
    parentThreadId: null,
  };

  const messageActions: ThreadChatMessageAction[] = [
    {
      id: "send-to-main",
      title: "Send to main thread",
      icon: "ArrowTurnBackward",
      roles: ["assistant"],
      run: (message) => sendToMain(message),
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-border px-1.5 py-1.5">
        <button
          type="button"
          onClick={() => openListTab(panel)}
          aria-label="Back to the side chat list"
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Icon name="ChevronLeft" className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-foreground" title={chat.title}>
            {chat.title}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
            <span>Side chat</span>
            {chat.promoted ? (
              <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-medium leading-4 text-primary">
                In list
              </span>
            ) : null}
            {chat.archived ? (
              <span className="rounded-full bg-muted px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                Archived
              </span>
            ) : null}
          </div>
        </div>
        <PromoteMenu chat={chat}>
          <button
            type="button"
            className={headerActionClass}
            aria-label={chat.promoted ? "Return to the side panel" : "Move to the thread list"}
            title={chat.promoted ? "Return to the side panel" : "Move to the thread list"}
          >
            <Icon name={chat.promoted ? "PanelRight" : "ListView"} className="size-3.5" />
          </button>
        </PromoteMenu>
        <button
          type="button"
          className={headerActionClass}
          aria-label={chat.archived ? "Restore side chat" : "Archive side chat"}
          title={chat.archived ? "Restore side chat" : "Archive side chat"}
          onClick={() => archive(chat)}
        >
          <Icon name={chat.archived ? "ArchiveRestore" : "Archive"} className="size-3.5" />
        </button>
        <DeleteChatDialog chat={chat}>
          <button
            type="button"
            className={`${headerActionClass} hover:text-destructive`}
            aria-label="Delete side chat"
            title="Delete side chat"
          >
            <Icon name="Trash2" className="size-3.5" />
          </button>
        </DeleteChatDialog>
      </div>
      <ThreadChat
        threadId={parsed.chatThreadId}
        variant="compact"
        layout="contained"
        permissionPolicy="inherit"
        className="min-h-0 flex-1"
        leadingContent={<ReplyingTo anchorText={parsed.anchorText} />}
        messageActions={messageActions}
      />
    </div>
  );
}