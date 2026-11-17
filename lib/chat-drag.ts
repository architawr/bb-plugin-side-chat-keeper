// Drag state shared by side-chat rows and the drop targets overlay. A tiny
// external store keeps rows from re-rendering their whole list on drag start.
import { useSyncExternalStore } from "react";
import type { SideChat } from "../rpc-contract";

export type DraggedChat = Pick<
  SideChat,
  "threadId" | "title" | "sourceThreadId" | "promoted" | "parentThreadId"
>;

let dragged: DraggedChat | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function beginChatDrag(
  event: { dataTransfer: DataTransfer | null },
  chat: DraggedChat,
): void {
  dragged = chat;
  if (event.dataTransfer !== null) {
    event.dataTransfer.effectAllowed = "move";
    // Plain text keeps the drag valid outside the app; our UI reads the store.
    event.dataTransfer.setData("text/plain", chat.title || chat.threadId);
  }
  emit();
}

export function endChatDrag(): void {
  if (dragged === null) return;
  dragged = null;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDraggedChat(): DraggedChat | null {
  return useSyncExternalStore(subscribe, () => dragged, () => null);
}
