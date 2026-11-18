// Shared frontend state and helpers for Side Chat Keeper.
import {
  experimental_useAppPanel,
  experimental_usePanelTabs,
  experimental_useRpcKeyedQuery,
  experimental_useRpcQuery,
  useBbContext,
  useBbNavigate,
  type ExperimentalPanelController,
} from "@get-bb/plugin-sdk/app";
import { useCallback, useEffect, useState } from "react";
import { rpcContract, type SideChat, type SideChatFacts } from "../rpc-contract";

export type { SideChat, SideChatFacts };

/** The fixed list tab and the action chat-viewer tab, registered in app.tsx. */
export const LIST_TAB_ID = "side-chats";
export const CHAT_TAB_ID = "side-chat-view";
const CORE_PLUGIN_ID = "side-chat";

export function useSideChats(threadId: string, enabled = true) {
  return experimental_useRpcQuery({
    contract: rpcContract,
    method: "list",
    input: { threadId },
    enabled: enabled && threadId !== "",
  });
}

export function useAllSideChats(projectId: string | null, includeArchived: boolean) {
  return experimental_useRpcQuery({
    contract: rpcContract,
    method: "listAll",
    input: { projectId, includeArchived },
  });
}

export function useSideChatFacts(keys: readonly string[]) {
  return experimental_useRpcKeyedQuery({
    contract: rpcContract,
    method: "facts",
    keys: [...keys],
    enabled: keys.length > 0,
  });
}

/** Whether a thread has at least one live side chat (drives tab visibility). */
export function useHasSideChats(threadId: string): boolean {
  const { data } = useSideChatFacts([threadId]);
  return (data?.[threadId]?.sideChatCount ?? 0) > 0;
}

export type ChatTabParams = {
  [key: string]: string;
  chatThreadId: string;
  sourceThreadId: string;
  anchorText: string;
  title: string;
};

export function parseChatTabParams(value: unknown): ChatTabParams | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.chatThreadId !== "string" ||
    record.chatThreadId.length === 0 ||
    typeof record.sourceThreadId !== "string" ||
    record.sourceThreadId.length === 0
  ) {
    return null;
  }
  return {
    chatThreadId: record.chatThreadId,
    sourceThreadId: record.sourceThreadId,
    anchorText: typeof record.anchorText === "string" ? record.anchorText : "",
    title: typeof record.title === "string" ? record.title : "Side chat",
  };
}

/** The chat being viewed in this surface's side panel, for the list selection. */
export function useCurrentSideChatId(): string | null {
  const tabs = experimental_usePanelTabs();
  const selected = tabs.tabs.find((tab) => tab.key === tabs.selectedKey);
  if (selected?.detail.kind !== "plugin" || selected.detail.params === null) {
    return null;
  }
  const params = selected.detail.params as Record<string, unknown>;
  if (selected.detail.pluginId === CORE_PLUGIN_ID) {
    return typeof params.threadId === "string" ? params.threadId : null;
  }
  if (
    selected.detail.pluginId !== "side-chat-keeper" ||
    selected.detail.tab.id !== CHAT_TAB_ID
  ) {
    return null;
  }
  return parseChatTabParams(params)?.chatThreadId ?? null;
}

/**
 * Open one side chat in the side panel. Focuses the bundled plugin's tab when
 * it is already open for this fork; otherwise opens (or focuses) our own chat
 * tab with those params — so a chat closed long ago reopens from the list.
 * Returns false when the surface has no side panel or the tab is not ready.
 */
export function openSideChatTab(
  panel: ExperimentalPanelController,
  chat: Pick<SideChat, "threadId" | "title" | "anchorText">,
  sourceThreadId: string,
): boolean {
  for (const tab of panel.getTabs().tabs) {
    if (tab.detail.kind !== "plugin" || tab.detail.params === null) continue;
    const params = tab.detail.params as Record<string, unknown>;
    if (
      tab.detail.pluginId === CORE_PLUGIN_ID &&
      params.threadId === chat.threadId
    ) {
      return panel.selectTab(tab.key);
    }
    if (
      tab.detail.pluginId === "side-chat-keeper" &&
      params.chatThreadId === chat.threadId
    ) {
      return panel.selectTab(tab.key);
    }
  }
  const params: ChatTabParams = {
    chatThreadId: chat.threadId,
    sourceThreadId,
    anchorText: chat.anchorText,
    title: chat.title,
  };
  return panel.openTab({
    tab: { id: CHAT_TAB_ID, context: { kind: "thread" }, availability: "action" },
    params,
    title: chat.title,
  });
}

export function openListTab(panel: ExperimentalPanelController): boolean {
  return panel.openTab({
    tab: { id: LIST_TAB_ID, context: { kind: "thread" }, availability: "fixed" },
  });
}

// --- Pending-open queue -----------------------------------------------------
// Surfaces without a side panel (the global page, a sidebar row menu while
// another thread is focused) navigate to the source thread first; the app
// overlay opens the tab once the route arrives.

export type PendingOpenRequest =
  | { kind: "list"; sourceThreadId: string }
  | {
      kind: "chat";
      sourceThreadId: string;
      chat: Pick<SideChat, "threadId" | "title" | "anchorText">;
    };

export type PendingOpen = PendingOpenRequest & { nonce: number };

let pending: PendingOpen | null = null;
const listeners = new Set<() => void>();

export function requestOpen(next: PendingOpenRequest) {
  pending = { ...next, nonce: Date.now() };
  for (const listener of listeners) listener();
}

function subscribePending(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Latest navigate handle, refreshed by the overlay for command callbacks. */
export const navigationRef: { current: ReturnType<typeof useBbNavigate> | null } = {
  current: null,
};

/** Mounted once per app window; completes pending opens after navigation. */
export function OpenQueueOverlay() {
  const context = useBbContext();
  const panel = experimental_useAppPanel();
  const navigate = useBbNavigate();
  navigationRef.current = navigate;
  const [, force] = useForceUpdate();
  useEffect(() => subscribePending(force), [force]);
  useEffect(() => {
    if (pending === null || context.threadId !== pending.sourceThreadId) return;
    const request = pending;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tryOpen = () => {
      const ok =
        request.kind === "list"
          ? openListTab(panel)
          : openSideChatTab(panel, request.chat, request.sourceThreadId);
      if (ok) {
        pending = null;
        for (const listener of listeners) listener();
        return;
      }
      // The tab may not be visible yet (sidebar data still settling). Retry.
      attempts += 1;
      if (attempts < 10) timer = setTimeout(tryOpen, 300);
      else {
        pending = null;
        for (const listener of listeners) listener();
      }
    };
    tryOpen();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [context.threadId, panel, force]);
  return null;
}

function useForceUpdate(): [number, () => void] {
  const [value, setValue] = useState(0);
  const force = useCallback(() => setValue((current) => current + 1), []);
  return [value, force];
}

// --- Presentation helpers ---------------------------------------------------

export function relativeTime(timestamp: number): string {
  const diffMs = timestamp - Date.now();
  const abs = Math.abs(diffMs);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (abs < 60_000) return "just now";
  if (abs < 3_600_000) return formatter.format(Math.round(diffMs / 60_000), "minute");
  if (abs < 86_400_000) return formatter.format(Math.round(diffMs / 3_600_000), "hour");
  if (abs < 7 * 86_400_000) return formatter.format(Math.round(diffMs / 86_400_000), "day");
  return new Date(timestamp).toLocaleDateString();
}

export interface ChatGroup {
  key: string;
  anchorText: string;
  chats: SideChat[];
}

/** Group chats by the message they reply to; tip forks get their own group. */
export function groupChats(chats: readonly SideChat[]): ChatGroup[] {
  const groups = new Map<string, ChatGroup>();
  for (const chat of chats) {
    const key =
      chat.anchorMessageId ??
      (chat.anchorText !== "" ? `text:${chat.anchorText}` : "__tip__");
    let group = groups.get(key);
    if (group === undefined) {
      group = { key, anchorText: chat.anchorText, chats: [] };
      groups.set(key, group);
    }
    group.chats.push(chat);
  }
  // Anchored groups first (newest anchor activity), tip group last.
  return [...groups.values()].sort((a, b) => {
    if (a.key === "__tip__") return 1;
    if (b.key === "__tip__") return -1;
    return (b.chats[0]?.updatedAt ?? 0) - (a.chats[0]?.updatedAt ?? 0);
  });
}

/** Chats anchored to one rendered message (id match, creation-time fallback). */
export function chatsForMessage(
  chats: readonly SideChat[],
  message: { id: string; createdAt: number },
): SideChat[] {
  return chats.filter(
    (chat) =>
      !chat.archived &&
      (chat.anchorMessageId === message.id ||
        (chat.anchorMessageId === null &&
          chat.anchorCreatedAt !== null &&
          chat.anchorCreatedAt === message.createdAt &&
          chat.anchorText !== "")),
  );
}