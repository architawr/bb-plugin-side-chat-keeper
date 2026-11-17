// The fixed "Side chat" viewer tab: the same compact ThreadChat the bundled
// plugin shows, plus a header with the move-to-thread-list menu. Its
// session-only target picks which fork to show; the tab itself never closes,
// so a side chat stays reachable even after its original tab was closed.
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

function ReplyingTo({ anchorText }: { anchorText: string }) {
  const trimmed = anchorText.trim();
  const [expanded, setExpanded] = useState(false);
  if (trimmed === "") return null;
  return (
    <div className="mx-1 mb-2 flex flex-col items-start gap-1">
      <span className="text-xs leading-none text-muted-foreground">
        <Icon name="CornerDownRight" className="mr-1 inline-block size-3 align-middle" />
        Replying to
      </span>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="max-w-full cursor-pointer rounded-md bg-muted p-1.5 text-left text-xs leading-5 text-foreground"
        title={expanded ? "Collapse" : "Show full message"}
      >
        <span className={expanded ? "block break-words" : "block max-h-20 overflow-hidden break-words"}>
          <Markdown
            content={trimmed}
            className="text-xs leading-5 [&_blockquote]:my-1 [&_h1]:mb-1 [&_h1]:mt-0 [&_h1]:text-sm [&_h2]:mb-1 [&_h2]:mt-0 [&_h2]:text-sm [&_h3]:mb-1 [&_h3]:mt-0 [&_h3]:text-xs [&_li]:mb-0 [&_ol]:mb-1 [&_p]:mb-1 [&_ul]:mb-1"
          />
        </span>
      </button>
    </div>
  );
}

export function SideChatView({ threadId, params }: ExperimentalThreadActionTabProps) {
  const sdk = useSdk();
  const panel = experimental_useAppPanel();
  const parsed = parseChatTabParams(params);
  const { data } = useSideChats(parsed?.sourceThreadId ?? threadId);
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

  const chat: Pick<
    SideChat,
    "threadId" | "title" | "promoted" | "sourceThreadId" | "parentThreadId"
  > = listed ?? {
    threadId: parsed.chatThreadId,
    title: parsed.title,
    promoted: false,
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
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() => openListTab(panel)}
          className="flex min-w-0 items-center gap-1.5 text-left text-sm font-semibold text-foreground hover:text-primary"
          title="Back to the side chat list"
        >
          <Icon name="ChevronLeft" className="size-4 shrink-0" />
          <span className="truncate">{chat.title}</span>
        </button>
        <PromoteMenu chat={chat}>
          <Button size="sm" variant={chat.promoted ? "outline" : "default"}>
            <Icon name={chat.promoted ? "Check" : "List"} className="size-3.5" />
            {chat.promoted ? "In list" : "Move to list"}
          </Button>
        </PromoteMenu>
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