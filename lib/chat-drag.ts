// Pointer drag from a side-chat row onto the real thread sidebar.
//
// The sidebar's own drag is pointer-driven, and its rows carry
// `data-sidebar-thread-id` / `data-sidebar-section-id` / `data-sidebar-project-id`
// in the DOM, so a drag started here can highlight the very row under the
// cursor and drop with the same meaning: nest under a thread, file into a
// section, become a root thread, or return to the side panel.
import { useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import type { SideChat } from "../rpc-contract";

export type DraggedChat = Pick<
  SideChat,
  | "threadId"
  | "title"
  | "sourceThreadId"
  | "projectId"
  | "promoted"
  | "parentThreadId"
  | "sectionId"
>;

export type DropTarget =
  | { kind: "thread"; threadId: string; label: string }
  | { kind: "section"; sectionId: string; label: string }
  | { kind: "project"; projectId: string; label: string }
  | { kind: "panel"; label: string };

export interface ChatDragState {
  chat: DraggedChat;
  x: number;
  y: number;
  target: DropTarget | null;
  /** False when the move is possible in principle but not here (other project). */
  valid: boolean;
  /** Why the target is refused, for the ghost. */
  reason: string | null;
}

const DRAG_THRESHOLD_PX = 4;
const CURSOR_STYLE_ID = "sck-drag-cursor";
const PANEL_ATTR = "data-sck-panel";

let state: ChatDragState | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setState(next: ChatDragState | null) {
  state = next;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatDrag(): ChatDragState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

/** Whether this row is the one being dragged (to dim it). */
export function useIsChatDragging(threadId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state?.chat.threadId === threadId,
    () => false,
  );
}

/** Drop handling lives in the overlay, which owns the RPC client and toasts. */
let dropHandler:
  | ((chat: DraggedChat, target: DropTarget) => void)
  | null = null;

export function setChatDropHandler(
  handler: (chat: DraggedChat, target: DropTarget) => void,
): () => void {
  dropHandler = handler;
  return () => {
    if (dropHandler === handler) dropHandler = null;
  };
}

/** Marker for "this element is the side-chat panel" drop zone. */
export const PANEL_DROP_ATTR = PANEL_ATTR;

// --- Highlighting the host's own rows ---------------------------------------

interface Painted {
  element: HTMLElement;
  backgroundColor: string;
  boxShadow: string;
  borderRadius: string;
  transition: string;
}

let painted: Painted | null = null;

function paint(element: HTMLElement) {
  if (painted?.element === element) return;
  unpaint();
  painted = {
    element,
    backgroundColor: element.style.backgroundColor,
    boxShadow: element.style.boxShadow,
    borderRadius: element.style.borderRadius,
    transition: element.style.transition,
  };
  element.style.transition = "background-color 80ms ease, box-shadow 80ms ease";
  element.style.backgroundColor =
    "color-mix(in oklab, currentColor 12%, transparent)";
  element.style.boxShadow =
    "inset 0 0 0 1px color-mix(in oklab, currentColor 30%, transparent)";
  element.style.borderRadius = "6px";
}

function unpaint() {
  if (painted === null) return;
  const { element } = painted;
  element.style.backgroundColor = painted.backgroundColor;
  element.style.boxShadow = painted.boxShadow;
  element.style.borderRadius = painted.borderRadius;
  element.style.transition = painted.transition;
  painted = null;
}

function installCursorStyle() {
  if (document.getElementById(CURSOR_STYLE_ID) !== null) return;
  const style = document.createElement("style");
  style.id = CURSOR_STYLE_ID;
  style.textContent = `
    body[data-sck-dragging], body[data-sck-dragging] * {
      cursor: grabbing !important;
      user-select: none !important;
    }
    body[data-sck-dragging][data-sck-drag-invalid], body[data-sck-dragging][data-sck-drag-invalid] * {
      cursor: no-drop !important;
    }
  `;
  document.head.appendChild(style);
}

// --- Target resolution ------------------------------------------------------

/** The label row of a section, so a drop paints the header, not the whole group. */
function sectionHeader(element: HTMLElement): HTMLElement {
  return (
    element.querySelector<HTMLElement>('[data-sidebar-sticky-tier="label"]') ??
    element
  );
}

/** Nudge the sidebar's scroll area while the pointer sits near its edges. */
function autoScroll(y: number) {
  const content = document.querySelector<HTMLElement>('[data-sidebar="content"]');
  if (content === null) return;
  const rect = content.getBoundingClientRect();
  const margin = 56;
  if (y < rect.top + margin) content.scrollBy({ top: -16 });
  else if (y > rect.bottom - margin) content.scrollBy({ top: 16 });
}

const labelCache = new WeakMap<HTMLElement, string>();

function labelOf(element: HTMLElement): string {
  const cached = labelCache.get(element);
  if (cached !== undefined) return cached;
  const text = (element.innerText ?? "").split("\n").find((line) => line.trim() !== "");
  const label = (text ?? "").trim();
  const value = label.length > 48 ? `${label.slice(0, 45).trimEnd()}…` : label;
  labelCache.set(element, value);
  return value;
}

function sectionTarget(
  element: HTMLElement,
  chat: DraggedChat,
): { target: DropTarget; valid: boolean; reason: string | null } | null {
  const raw = element.getAttribute("data-sidebar-section-id") ?? "";
  const label = labelOf(element) || "Section";
  if (raw.startsWith("project:")) {
    const projectId = raw.slice("project:".length);
    return {
      target: { kind: "project", projectId, label },
      valid: projectId === chat.projectId,
      reason:
        projectId === chat.projectId
          ? null
          : "A side chat stays in the project it was started in",
    };
  }
  // Sidebar section ids are "<kind>:<id>"; only a real section is a home.
  if (!raw.startsWith("section:")) return null;
  const sectionId = raw.slice("section:".length);
  if (sectionId === "") return null;
  const projectId =
    element.closest<HTMLElement>("[data-sidebar-project-id]")?.getAttribute(
      "data-sidebar-project-id",
    ) ?? null;
  return {
    target: { kind: "section", sectionId, label },
    valid: projectId === null || projectId === chat.projectId,
    reason:
      projectId === null || projectId === chat.projectId
        ? null
        : "A side chat stays in the project it was started in",
  };
}

function resolveTarget(
  x: number,
  y: number,
  chat: DraggedChat,
): { target: DropTarget | null; element: HTMLElement | null; valid: boolean; reason: string | null } {
  autoScroll(y);
  const under = document.elementFromPoint(x, y);
  if (!(under instanceof HTMLElement)) {
    return { target: null, element: null, valid: false, reason: null };
  }
  if (under.closest(`[${PANEL_ATTR}]`) !== null) {
    return chat.promoted
      ? {
          target: { kind: "panel", label: "Side panel" },
          element: null,
          valid: true,
          reason: null,
        }
      : { target: null, element: null, valid: false, reason: null };
  }
  const threadElement = under.closest<HTMLElement>("[data-sidebar-thread-id]");
  const threadId = threadElement?.getAttribute("data-sidebar-thread-id") ?? null;
  if (threadElement !== null && threadId !== null) {
    if (threadId === chat.threadId) {
      return { target: null, element: null, valid: false, reason: null };
    }
    return {
      target: { kind: "thread", threadId, label: labelOf(threadElement) || threadId },
      element: threadElement,
      valid: true,
      reason: null,
    };
  }
  const sectionElement = under.closest<HTMLElement>("[data-sidebar-section-id]");
  if (sectionElement !== null) {
    const resolved = sectionTarget(sectionElement, chat);
    if (resolved !== null) {
      return { ...resolved, element: sectionHeader(sectionElement) };
    }
  }
  const projectElement = under.closest<HTMLElement>("[data-sidebar-project-id]");
  if (projectElement !== null) {
    const projectId = projectElement.getAttribute("data-sidebar-project-id") ?? "";
    return {
      target: { kind: "project", projectId, label: labelOf(projectElement) || "Project" },
      element: sectionHeader(projectElement),
      valid: projectId === chat.projectId,
      reason:
        projectId === chat.projectId
          ? null
          : "A side chat stays in the project it was started in",
    };
  }
  return { target: null, element: null, valid: false, reason: null };
}

// --- Gesture ----------------------------------------------------------------

export function beginChatDrag(
  event: ReactPointerEvent<HTMLElement>,
  chat: DraggedChat,
): void {
  if (event.button !== 0 || event.pointerType === "touch") return;
  const target = event.target;
  // Buttons that open menus or confirm a delete keep their own gesture.
  if (target instanceof Element && target.closest("[data-sck-drag-ignore]") !== null) {
    return;
  }
  const startX = event.clientX;
  const startY = event.clientY;
  let active = false;
  let leftPanel = false;

  const onMove = (moveEvent: PointerEvent) => {
    if (!active) {
      if (
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) <
        DRAG_THRESHOLD_PX
      ) {
        return;
      }
      active = true;
      installCursorStyle();
      document.body.dataset.sckDragging = "";
      window.getSelection()?.removeAllRanges();
    }
    const resolved = resolveTarget(moveEvent.clientX, moveEvent.clientY, chat);
    // "Back to the panel" only counts once the drag has been outside it, so a
    // small wobble inside the list never demotes a promoted chat.
    if (resolved.target !== null && resolved.target.kind !== "panel") {
      leftPanel = true;
    }
    const effective =
      resolved.target?.kind === "panel" && !leftPanel
        ? { target: null, element: null, valid: false, reason: null }
        : resolved;
    paintIfNeeded(effective.element);
    document.body.toggleAttribute("data-sck-drag-invalid", !effective.valid);
    setState({
      chat,
      x: moveEvent.clientX,
      y: moveEvent.clientY,
      target: effective.target,
      valid: effective.valid,
      reason: effective.reason,
    });
  };

  const finish = (drop: boolean) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("pointerout", onPointerOut);
    const current = state;
    const wasActive = active;
    active = false;
    unpaint();
    delete document.body.dataset.sckDragging;
    document.body.removeAttribute("data-sck-drag-invalid");
    setState(null);
    if (wasActive) {
      // A short drag that ends back on the row must not also open the chat.
      const swallow = (clickEvent: MouseEvent) => {
        clickEvent.stopPropagation();
        clickEvent.preventDefault();
      };
      window.addEventListener("click", swallow, true);
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    }
    if (drop && wasActive && current?.target != null && current.valid) {
      dropHandler?.(current.chat, current.target);
    }
  };

  const onUp = () => finish(true);
  const onCancel = () => finish(false);
  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      finish(false);
    }
  };
  const onBlur = () => finish(false);
  const onPointerOut = (outEvent: PointerEvent) => {
    if (outEvent.relatedTarget === null) finish(false);
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("blur", onBlur);
  document.addEventListener("pointerout", onPointerOut);
}

function paintIfNeeded(element: HTMLElement | null) {
  if (element === null) {
    unpaint();
    return;
  }
  paint(element);
}

/** Text for the ghost line under the chip. */
export function describeTarget(current: ChatDragState): string {
  if (current.target === null) return "Drop on a thread, a section, or the side panel";
  if (!current.valid) return current.reason ?? "Not available here";
  switch (current.target.kind) {
    case "thread":
      return `Nest under “${current.target.label}”`;
    case "section":
      return `Move to “${current.target.label}”`;
    case "project":
      return `Make a thread in “${current.target.label}”`;
    case "panel":
      return "Back to side chats";
  }
}
