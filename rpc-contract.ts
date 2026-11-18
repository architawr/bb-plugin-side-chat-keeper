// Shared RPC contract: imported by the server (handlers), the CLI, and the
// frontend live hooks. Only dependency-free helpers live here so the app
// bundle can import it safely.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const sideChatSchema = z.object({
  threadId: z.string(),
  title: z.string(),
  sourceThreadId: z.string(),
  sourceTitle: z.string().nullable(),
  projectId: z.string(),
  /** The quoted text the fork replies to; "" for a fork from the thread tip. */
  anchorText: z.string(),
  /** Source-timeline conversation row id the anchor matched, when resolved. */
  anchorMessageId: z.string().nullable(),
  anchorMessageSeq: z.number().nullable(),
  anchorCreatedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  status: z.string(),
  archived: z.boolean(),
  /** Visible in the main thread list (promoted). */
  promoted: z.boolean(),
  parentThreadId: z.string().nullable(),
  sectionId: z.string().nullable(),
  preview: z.string().nullable(),
});
export type SideChat = z.infer<typeof sideChatSchema>;

export const factsSchema = z.object({
  isSideChat: z.boolean(),
  promoted: z.boolean(),
  sourceThreadId: z.string().nullable(),
  sideChatCount: z.number(),
});
export type SideChatFacts = z.infer<typeof factsSchema>;

export const rpcContract = defineRpcContract({
  /** Side chats of one source thread, newest first, archived included. */
  list: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ chats: z.array(sideChatSchema) }).strict(),
    tags: ({ threadId }) => [`sc:${threadId}`],
  },
  /** Every side chat, optionally narrowed to one project. */
  listAll: {
    input: z
      .object({
        projectId: z.string().trim().min(1).nullable(),
        includeArchived: z.boolean(),
      })
      .strict(),
    output: z.object({ chats: z.array(sideChatSchema) }).strict(),
    tags: () => ["sc-all"],
  },
  /** Per-thread facts for menus, badges, and row metadata (keyed read). */
  facts: {
    input: z.object({ keys: z.array(z.string().trim().min(1)).max(200) }).strict(),
    output: z.record(z.string(), factsSchema),
    keyTags: (key) => [`sc:${key}`, "sc-all"],
  },
  /** Move a side chat into the main thread list. */
  promote: {
    input: z
      .object({
        threadId: z.string().trim().min(1),
        mode: z.enum(["root", "child"]),
        parentThreadId: z.string().trim().min(1).optional(),
        sectionId: z.string().trim().min(1).nullable().optional(),
      })
      .strict(),
    output: z.object({ chat: sideChatSchema }).strict(),
  },
  /** Return a promoted side chat to the hidden side-panel pool. */
  demote: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ chat: sideChatSchema }).strict(),
  },
  /** Archive a side chat: it leaves the list and the thread list, kept on disk. */
  archive: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ chat: sideChatSchema }).strict(),
  },
  /** Bring an archived side chat back into the list. */
  unarchive: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ chat: sideChatSchema }).strict(),
  },
  /** Delete a side chat and its thread for good. */
  deleteChat: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ threadId: z.string() }).strict(),
  },
  /** Start a new side chat from the thread tip via the bundled plugin. */
  create: {
    input: z.object({ sourceThreadId: z.string().trim().min(1) }).strict(),
    output: z.object({ threadId: z.string() }).strict(),
  },
});