// bb-plugin-side-chat-keeper — frontend entry.
//
// Surfaces:
// - a "Side chats" list tab in each thread's side panel and an action tab that
//   reopens any one side chat (the list brings closed chats back),
// - a chip beside messages that have side chats,
// - thread-menu actions and a row badge for promoted side chats,
// - a global Side chats page with its own sidebar list.
import {
  definePluginApp,
  experimental_THREAD_ACTION_GROUPS,
  useRpc,
  type ExperimentalThreadTabProps,
  type ExperimentalThreadRowMetadataDataInput,
  type ExperimentalThreadRowMetadataProps,
  type PluginCommandContext,
  type PluginThreadActionDataInput,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract, SideChatFacts } from "./rpc-contract";
import { Icon } from "@/components/ui/icon";
import {
  navigationRef,
  openListTab,
  OpenQueueOverlay,
  requestOpen,
  useHasSideChats,
  useSideChatFacts,
} from "@/lib/side-chats";
import { SideChatsPanel } from "@/components/side-chats-panel";
import { SideChatView } from "@/components/side-chat-view";
import { MessageChip } from "@/components/message-chip";
import { ChatDragOverlay } from "@/components/chat-drag-overlay";
import {
  SideChatsPage,
  SideChatsSidebar,
} from "@/components/side-chats-page";

function useListTabVisible({ threadId }: ExperimentalThreadTabProps): boolean {
  return useHasSideChats(threadId);
}

interface FactsData {
  facts: Record<string, SideChatFacts> | undefined;
  rpc: ReturnType<typeof useRpc<typeof rpcContract>>;
}

function useFactsData({ threadIds }: PluginThreadActionDataInput): FactsData {
  const { data } = useSideChatFacts(threadIds);
  const rpc = useRpc<typeof rpcContract>();
  return { facts: data, rpc };
}

function useRowFacts({ threads }: ExperimentalThreadRowMetadataDataInput) {
  return useSideChatFacts(threads.map((thread) => thread.id)).data;
}

function PromotedBadge({
  thread,
  data,
}: ExperimentalThreadRowMetadataProps<Record<string, SideChatFacts> | undefined>) {
  if (data?.[thread.id]?.promoted !== true) return null;
  return (
    <span
      title="Side chat moved into the thread list"
      className="inline-flex items-center gap-0.5 text-primary"
    >
      <Icon name="SideChat" className="size-3" />
      SC
    </span>
  );
}

function ShowSideChatsCommand({ threadId, experimental_panel }: PluginCommandContext) {
  if (threadId !== null && openListTab(experimental_panel)) return;
  navigationRef.current?.toPluginPanel("side-chats");
}

export default definePluginApp((app) => {
  app.slots.experimental_tab({
    id: "side-chats",
    context: { kind: "thread" },
    availability: "fixed",
    title: "Side chats",
    icon: "SideChat",
    layout: "flush",
    component: SideChatsPanel,
    useVisible: useListTabVisible,
  });
  app.slots.experimental_tab({
    id: "side-chat-view",
    context: { kind: "thread" },
    availability: "action",
    title: "Side chat",
    icon: "SideChat",
    layout: "flush",
    component: SideChatView,
  });

  app.slots.experimental_messageMetadata({
    id: "side-chat-chip",
    placement: "actionRow",
    component: MessageChip,
  });

  // "Side chats (N)" in every thread menu that has them.
  app.slots.experimental_threadAction<FactsData>({
    id: "open-side-chats",
    title: "Side chats",
    icon: "SideChat",
    group: experimental_THREAD_ACTION_GROUPS.organize,
    useData: useFactsData,
    item: ({ thread, data, navigate, experimental_panel }) => {
      const count = data.facts?.[thread.id]?.sideChatCount ?? 0;
      if (count === 0) return null;
      return {
        label: `Side chats (${count})`,
        icon: "SideChat",
        run: () => {
          if (!openListTab(experimental_panel)) {
            navigate.toThread(thread.id);
            requestOpen({ kind: "list", sourceThreadId: thread.id });
          }
        },
      };
    },
  });

  // Manage a side chat that was moved into the main thread list.
  app.slots.experimental_threadAction<FactsData>({
    id: "side-chat-manage",
    title: "Side chat",
    icon: "SideChat",
    group: experimental_THREAD_ACTION_GROUPS.organize,
    order: 10,
    useData: useFactsData,
    item: ({ thread, data, navigate }) => {
      const facts = data.facts?.[thread.id];
      if (facts?.isSideChat !== true || !facts.promoted) return null;
      const sourceThreadId = facts.sourceThreadId;
      const previousParent = thread.parentThreadId;
      return {
        label: "Side chat",
        detail: "In the thread list",
        icon: "SideChat",
        choices: {
          items: [
            ...(sourceThreadId !== null
              ? [
                  {
                    id: "open-source",
                    label: "Open source thread",
                    icon: "ArrowUpRight" as const,
                  },
                ]
              : []),
            { id: "demote", label: "Return to side panel", icon: "SideChat" as const },
          ],
        },
        run: ({ value }) => {
          if (value === "open-source" && sourceThreadId !== null) {
            navigate.toThread(sourceThreadId);
            return;
          }
          if (value === "demote") {
            void data.rpc
              .call("demote", { threadId: thread.id })
              .then(() => {
                toast.success("Returned to side chats", {
                  action: {
                    label: "Undo",
                    onClick: () => {
                      void data.rpc
                        .call("promote", {
                          threadId: thread.id,
                          mode: previousParent !== null ? "child" : "root",
                          ...(previousParent !== null
                            ? { parentThreadId: previousParent }
                            : {}),
                        })
                        .catch((cause) => toast.error(String(cause)));
                    },
                  },
                });
              })
              .catch((cause) => toast.error(String(cause)));
          }
        },
      };
    },
  });

  app.slots.experimental_threadRowMetadata<Record<string, SideChatFacts> | undefined>({
    id: "side-chat-badge",
    order: 20,
    useData: useRowFacts,
    component: PromotedBadge,
  });

  app.slots.navPanel({
    id: "side-chats",
    title: "Side chats",
    icon: "SideChat",
    path: "side-chats",
    component: SideChatsPage,
    experimental_sidebar: SideChatsSidebar,
  });

  app.slots.experimental_appOverlay({
    id: "side-chat-open-queue",
    component: OpenQueueOverlay,
  });

  app.slots.experimental_appOverlay({
    id: "side-chat-drag-ghost",
    component: ChatDragOverlay,
  });

  app.commands.register({
    id: "show-side-chats",
    title: "Side chats: show list",
    run: ShowSideChatsCommand,
  });
});