// bb-plugin-side-chat-keeper — backend.
//
// Side chats are hidden fork threads created by bb's bundled `side-chat`
// plugin (originKind "fork", originPluginId "side-chat"). Their panel tabs are
// client-only: closing one loses the only UI path back to the fork. This
// plugin indexes those forks, resolves the message each one replies to, and
// exposes list / promote / demote operations over RPC, CLI, and realtime
// invalidation so every surface stays current.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { rpcContract, type SideChat, type SideChatFacts } from "./rpc-contract";

export type { SideChat, SideChatFacts };

/** The bundled plugin that creates side chats. */
const CORE_PLUGIN_ID = "side-chat";
/** Must match REPLY_SEED_PREFIX in bb's plugins/side-chat/server.ts. */
const REPLY_SEED_PREFIX =
  "Replying to this earlier message in the conversation:\n\n";
const LIST_PAGE_SIZE = 100;
const LIST_MAX_THREADS = 500;
const PREVIEW_MAX_CHATS = 20;
const PREVIEW_CONCURRENCY = 4;
const ANCHOR_TIMELINE_MAX_PAGES = 12;
/** A completed search that found nothing retries rarely; a matched anchor never expires. */
const ANCHOR_MISS_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
/** Safety TTL for the event-invalidated fork-count index used by `facts`. */
const FORK_COUNTS_TTL_MS = 60 * 1000;
const SHALLOW_CACHE_MAX = 1000;

interface AnchorRow {
  anchor_text: string;
  anchor_message_id: string | null;
  anchor_message_seq: number | null;
  anchor_created_at: number | null;
  resolved_at: number;
}

interface ConversationRowLike {
  kind: string;
  role?: string;
  id?: string;
  text?: string;
  messageSeq?: number;
  createdAt?: number;
  children?: readonly ConversationRowLike[] | null;
}

function isSideChatFork(thread: {
  originKind: string | null;
  originPluginId: string | null;
}): boolean {
  return thread.originKind === "fork" && thread.originPluginId === CORE_PLUGIN_ID;
}

export default async function plugin(bb: BbPluginApi) {
  bb.log.info("loaded");

  const db = bb.storage.database();
  bb.storage.migrate(db, [
    `CREATE TABLE anchor_cache (
       thread_id TEXT PRIMARY KEY,
       anchor_text TEXT NOT NULL,
       anchor_message_id TEXT,
       anchor_message_seq INTEGER,
       anchor_created_at INTEGER,
       resolved_at INTEGER NOT NULL
     );`,
  ]);
  const selectAnchorStmt = db.prepare(
    "SELECT anchor_text, anchor_message_id, anchor_message_seq, anchor_created_at, resolved_at FROM anchor_cache WHERE thread_id=?",
  );
  const upsertAnchorStmt = db.prepare(
    `INSERT INTO anchor_cache (thread_id, anchor_text, anchor_message_id, anchor_message_seq, anchor_created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(thread_id) DO UPDATE SET
       anchor_text=excluded.anchor_text,
       anchor_message_id=excluded.anchor_message_id,
       anchor_message_seq=excluded.anchor_message_seq,
       anchor_created_at=excluded.anchor_created_at,
       resolved_at=excluded.resolved_at`,
  );
  const deleteAnchorStmt = db.prepare("DELETE FROM anchor_cache WHERE thread_id=?");

  const readAnchor = (threadId: string): AnchorRow | undefined =>
    selectAnchorStmt.get(threadId) as AnchorRow | undefined;
  const writeAnchor = (threadId: string, row: AnchorRow) => {
    upsertAnchorStmt.run(
      threadId,
      row.anchor_text,
      row.anchor_message_id,
      row.anchor_message_seq,
      row.anchor_created_at,
      row.resolved_at,
    );
  };

  /** In-memory cache of seed text from shallow passes (`listAll`) to avoid repeated events.list and DB writes. */
  const shallowAnchors = new Map<string, AnchorRow>();
  const rememberShallow = (threadId: string, row: AnchorRow) => {
    shallowAnchors.delete(threadId);
    shallowAnchors.set(threadId, row);
    if (shallowAnchors.size > SHALLOW_CACHE_MAX) {
      const oldest = shallowAnchors.keys().next().value;
      if (oldest !== undefined) shallowAnchors.delete(oldest);
    }
  };

  /** Cached side-chat count per source thread for `facts`, invalidated by lifecycle events. */
  let forkCountsCache: { at: number; counts: Map<string, number> } | null = null;
  let forkCountsInFlight: Promise<Map<string, number>> | null = null;
  let forkCountsGeneration = 0;

  function invalidateForkCounts() {
    forkCountsGeneration++;
    forkCountsCache = null;
  }

  async function getForkCounts(): Promise<Map<string, number>> {
    if (forkCountsCache !== null && Date.now() - forkCountsCache.at < FORK_COUNTS_TTL_MS) {
      return forkCountsCache.counts;
    }
    if (forkCountsInFlight !== null) return forkCountsInFlight;
    const gen = forkCountsGeneration;
    const run = listForks({ includeArchived: true })
      .then((allForks) => {
        const counts = new Map<string, number>();
        for (const fork of allForks) {
          const source = fork.sourceThreadId as string;
          counts.set(source, (counts.get(source) ?? 0) + 1);
        }
        if (forkCountsGeneration === gen) {
          forkCountsCache = { at: Date.now(), counts };
        }
        return counts;
      })
      .finally(() => {
        if (forkCountsInFlight === run) forkCountsInFlight = null;
      });
    forkCountsInFlight = run;
    return run;
  }

  function invalidate(...threadIds: (string | null | undefined)[]) {
    invalidateForkCounts();
    const tags = new Set<string>(["sc-all"]);
    for (const id of threadIds) if (id) tags.add(`sc:${id}`);
    bb.rpc.experimental_invalidate([...tags]);
  }

  /** Page through threads.list with the side-chat filters applied. */
  async function listForks(args: {
    sourceThreadId?: string;
    projectId?: string | null;
    includeArchived: boolean;
  }): Promise<
    {
      id: string;
      title: string | null;
      titleFallback: string | null;
      sourceThreadId: string | null;
      projectId: string;
      createdAt: number;
      updatedAt: number;
      status: string;
      archivedAt: number | null;
      visibility: string;
      parentThreadId: string | null;
      sectionId: string | null;
    }[]
  > {
    const out: Awaited<ReturnType<typeof bb.sdk.threads.list>> = [];
    const archivedStates = args.includeArchived ? [false, true] : [false];
    for (const archived of archivedStates) {
      let offset = 0;
      for (;;) {
        const page = await bb.sdk.threads.list({
          originKind: "fork",
          originPluginId: CORE_PLUGIN_ID,
          includeHidden: true,
          archived,
          ...(args.sourceThreadId ? { sourceThreadId: args.sourceThreadId } : {}),
          ...(args.projectId ? { projectId: args.projectId } : {}),
          limit: LIST_PAGE_SIZE,
          offset,
        });
        out.push(...page);
        if (page.length < LIST_PAGE_SIZE || out.length >= LIST_MAX_THREADS) break;
        offset += page.length;
      }
    }
    return out
      .filter((thread) => thread.sourceThreadId !== null)
      .map((thread) => ({
        id: thread.id,
        title: thread.title,
        titleFallback: thread.titleFallback,
        sourceThreadId: thread.sourceThreadId,
        projectId: thread.projectId,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        status: thread.status,
        archivedAt: thread.archivedAt,
        visibility: thread.visibility,
        parentThreadId: thread.parentThreadId,
        sectionId: thread.sectionId,
      }));
  }

  /** The seed text the core plugin prepended when the fork was created. */
  async function readAnchorText(forkId: string): Promise<string | null> {
    const events = await bb.sdk.threads.events.list({
      threadId: forkId,
      types: ["client/turn/requested"],
      order: "asc",
      limit: "10",
    });
    for (const event of events) {
      const input = (event.data as { input?: unknown }).input;
      if (!Array.isArray(input)) continue;
      for (const part of input) {
        if (
          typeof part === "object" &&
          part !== null &&
          (part as { type?: unknown }).type === "text" &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          const text = (part as { text: string }).text;
          if (text.startsWith(REPLY_SEED_PREFIX)) {
            return text.slice(REPLY_SEED_PREFIX.length).trim();
          }
        }
      }
    }
    return null;
  }

  function collectConversationRows(
    rows: readonly ConversationRowLike[],
    out: ConversationRowLike[],
  ) {
    for (const row of rows) {
      if (row.kind === "conversation") out.push(row);
      if (row.children != null) collectConversationRows(row.children, out);
    }
  }

  interface CachedTimeline {
    pages: ConversationRowLike[][];
    nextCursor: { anchorId: string; anchorSeq: string } | null;
    exhausted: boolean;
  }

  /**
   * Lazily fetch timeline pages for a source thread and share them across
   * multiple forks resolved in the same request, so N forks do not scan the
   * same 12 timeline pages N times.
   */
  async function getTimelinePage(
    sourceThreadId: string,
    pageIndex: number,
    cache: Map<string, CachedTimeline>,
  ): Promise<ConversationRowLike[] | null> {
    let entry = cache.get(sourceThreadId);
    if (entry === undefined) {
      entry = { pages: [], nextCursor: null, exhausted: false };
      cache.set(sourceThreadId, entry);
    }
    while (entry.pages.length <= pageIndex && !entry.exhausted) {
      const cursor = entry.nextCursor;
      const timeline = await bb.sdk.threads.timeline({
        threadId: sourceThreadId,
        includeNestedRows: "true",
        ...(cursor !== null
          ? { beforeAnchorId: cursor.anchorId, beforeAnchorSeq: cursor.anchorSeq }
          : {}),
      });
      const rows: ConversationRowLike[] = [];
      collectConversationRows(timeline.rows as ConversationRowLike[], rows);
      entry.pages.push(rows);
      const older = timeline.timelinePage.olderCursor;
      if (older === null) {
        entry.nextCursor = null;
        entry.exhausted = true;
      } else {
        entry.nextCursor = {
          anchorId: older.anchorId,
          anchorSeq: String(older.anchorSeq),
        };
      }
    }
    return entry.pages[pageIndex] ?? null;
  }

  /**
   * Match the anchor text against the source thread's conversation rows,
   * newest page first. Exact text wins; a selection anchor matches as a
   * substring. Returns the newest matching row.
   */
  async function matchAnchorMessage(
    sourceThreadId: string,
    anchorText: string,
    timelineCache: Map<string, CachedTimeline>,
  ): Promise<{
    id: string;
    messageSeq: number;
    createdAt: number;
    text: string;
  } | null> {
    const raw = anchorText.trim();
    const truncated = /(?:…|\.\.\.)$/.test(raw);
    const needle = truncated ? raw.replace(/(?:…|\.\.\.)$/, "").trim() : raw;
    // A fragment cut from a title is short; only trust a long one.
    if (needle.length < (truncated ? 20 : 1)) return null;
    let substringMatch: {
      id: string;
      messageSeq: number;
      createdAt: number;
      text: string;
    } | null = null;
    for (let page = 0; page < ANCHOR_TIMELINE_MAX_PAGES; page++) {
      const rows = await getTimelinePage(sourceThreadId, page, timelineCache);
      if (rows === null) break;
      // Rows arrive oldest-first inside a page; scan backwards for the newest match.
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        if (typeof row.text !== "string" || typeof row.id !== "string") continue;
        const text = row.text.trim();
        const found = {
          id: row.id,
          messageSeq: typeof row.messageSeq === "number" ? row.messageSeq : 0,
          createdAt: typeof row.createdAt === "number" ? row.createdAt : 0,
          text: row.text,
        };
        if (text === needle) return found;
        if (substringMatch === null && text.includes(needle)) substringMatch = found;
      }
    }
    return substringMatch;
  }

  /**
   * Old forks recorded the quote only in their title, truncated to `…`:
   * "Replying to this earlier message in the conversation: <first line>…".
   */
  function titleQuote(title: string | null): string | null {
    const text = title?.trim() ?? "";
    const marker = "Replying to this earlier message in the conversation:";
    if (!text.startsWith(marker)) return null;
    const quote = text.slice(marker.length).trim();
    return quote === "" ? null : quote;
  }

  /** Resolve (and cache) the anchor of one fork. */
  async function resolveAnchor(
    forkId: string,
    sourceThreadId: string,
    deep: boolean,
    titleFallback: string | null,
    timelineCache: Map<string, CachedTimeline>,
  ): Promise<AnchorRow> {
    const cached = readAnchor(forkId);
    const now = Date.now();
    if (cached !== undefined) {
      // A matched anchor is immutable (a fork's seed message never changes);
      // never re-scan the source thread timeline for it.
      if (cached.anchor_message_id !== null) return cached;
      if (!deep && cached.anchor_text !== "") return cached;
      // An empty anchor is a completed search too: retry it rarely, not never.
      if (now - cached.resolved_at < ANCHOR_MISS_RETRY_AFTER_MS) return cached;
    }
    if (!deep) {
      const shallow = shallowAnchors.get(forkId);
      if (shallow !== undefined) return shallow;
    }
    let anchorText = "";
    let fromTitle = false;
    let failed = false;
    try {
      anchorText = (await readAnchorText(forkId)) ?? "";
    } catch (error) {
      failed = true;
      bb.log.warn(
        `anchor seed read failed for ${forkId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      if (cached !== undefined) return cached;
    }
    // Forks from before the seed was recorded keep the quote only in the
    // title, cut short with an ellipsis. It still names the chat and can
    // locate the message by prefix.
    if (anchorText === "") {
      const quote = titleQuote(titleFallback);
      if (quote !== null) {
        anchorText = quote;
        fromTitle = true;
      }
    }
    let match: {
      id: string;
      messageSeq: number;
      createdAt: number;
      text: string;
    } | null = null;
    let searched = false;
    if (deep && anchorText !== "") {
      try {
        match = await matchAnchorMessage(sourceThreadId, anchorText, timelineCache);
        searched = match === null;
      } catch (error) {
        failed = true;
        bb.log.warn(
          `anchor match failed for ${forkId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    const row: AnchorRow = {
      // A quote recovered from a title is a truncation; the matched message
      // holds the whole text, which reads better in titles and chips.
      anchor_text:
        fromTitle && match !== null ? match.text.trim() : anchorText,
      anchor_message_id: match?.id ?? null,
      anchor_message_seq: match?.messageSeq ?? null,
      anchor_created_at: match?.createdAt ?? null,
      resolved_at: now,
    };
    // Cache successful matches and completed searches (including a miss) so a
    // miss is not retried on every panel open. A failed read or search writes
    // nothing, so the next call tries again. A shallow pass (the global list)
    // keeps its seed text in memory so repeated opens do not re-fetch events.
    if (match !== null || (deep && searched && !failed)) {
      writeAnchor(forkId, row);
      shallowAnchors.delete(forkId);
    } else if (!deep && !failed) {
      rememberShallow(forkId, row);
    }
    return row;
  }

  /** Fork titles inherit the reply seed; show the quoted message instead. */
  function cleanTitle(raw: string | null, anchorText: string): string {
    const title = raw?.trim() ?? "";
    const anchor = anchorText.trim();
    if (
      title !== "" &&
      !title.startsWith(REPLY_SEED_PREFIX.trim())
    ) {
      return title;
    }
    if (anchor !== "") {
      const firstLine = anchor.split("\n").find((line) => line.trim() !== "") ?? "";
      const text = firstLine.replace(/^#+\s*/, "").trim();
      if (text !== "") {
        return text.length > 70 ? `${text.slice(0, 67).trimEnd()}…` : text;
      }
    }
    return "Side chat";
  }

  async function mapLimit<T, R>(
    items: readonly T[],
    limit: number,
    fn: (item: T, index: number) => Promise<R>,
  ): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await fn(items[index] as T, index);
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
  }

  async function toSideChat(
    fork: Awaited<ReturnType<typeof listForks>>[number],
    args: {
      withPreview: boolean;
      resolveAnchors: boolean;
      sourceTitles: Map<string, string>;
      timelineCache: Map<string, CachedTimeline>;
      previews?: Map<string, string | null>;
    },
  ): Promise<SideChat> {
    const anchor = await resolveAnchor(
      fork.id,
      fork.sourceThreadId as string,
      args.resolveAnchors,
      fork.title ?? fork.titleFallback ?? null,
      args.timelineCache,
    );
    let preview: string | null = null;
    if (args.previews !== undefined) {
      preview = args.previews.get(fork.id) ?? null;
    } else if (args.withPreview) {
      try {
        const output = await bb.sdk.threads.output({ threadId: fork.id });
        preview = output.output;
      } catch {
        preview = null;
      }
    }
    return {
      threadId: fork.id,
      title: cleanTitle(fork.title ?? fork.titleFallback, anchor.anchor_text),
      sourceThreadId: fork.sourceThreadId as string,
      sourceTitle: args.sourceTitles.get(fork.sourceThreadId as string) ?? null,
      projectId: fork.projectId,
      anchorText: anchor.anchor_text,
      anchorMessageId: anchor.anchor_message_id,
      anchorMessageSeq: anchor.anchor_message_seq,
      anchorCreatedAt: anchor.anchor_created_at,
      createdAt: fork.createdAt,
      updatedAt: fork.updatedAt,
      status: fork.status,
      archived: fork.archivedAt !== null,
      promoted: fork.visibility === "visible",
      parentThreadId: fork.parentThreadId,
      sectionId: fork.sectionId,
      preview,
    };
  }

  async function loadSingleSideChat(threadId: string): Promise<SideChat | null> {
    const thread = await bb.sdk.threads.get({ threadId });
    if (!isSideChatFork(thread) || thread.sourceThreadId === null) return null;
    const sourceTitles = new Map<string, string>();
    try {
      const source = await bb.sdk.threads.get({ threadId: thread.sourceThreadId });
      sourceTitles.set(source.id, source.title ?? source.titleFallback ?? source.id);
    } catch {
      /* source thread may have been deleted */
    }
    return toSideChat(
      {
        id: thread.id,
        title: thread.title,
        titleFallback: thread.titleFallback,
        sourceThreadId: thread.sourceThreadId,
        projectId: thread.projectId,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        status: thread.status,
        archivedAt: thread.archivedAt,
        visibility: thread.visibility,
        parentThreadId: thread.parentThreadId,
        sectionId: thread.sectionId,
      },
      {
        withPreview: false,
        resolveAnchors: true,
        sourceTitles,
        timelineCache: new Map(),
      },
    );
  }

  async function listChats(args: {
    sourceThreadId?: string;
    projectId?: string | null;
    includeArchived: boolean;
    withPreview: boolean;
    resolveAnchors: boolean;
  }): Promise<SideChat[]> {
    const forks = await listForks(args);
    forks.sort((a, b) => b.updatedAt - a.updatedAt);
    const sourceIds = [...new Set(forks.map((fork) => fork.sourceThreadId as string))];
    const sourceTitles = new Map<string, string>();
    for (let i = 0; i < sourceIds.length; i += 200) {
      const page = await bb.sdk.threads.list({
        threadIds: sourceIds.slice(i, i + 200),
        includeHidden: true,
        limit: 200,
      });
      for (const thread of page) {
        sourceTitles.set(thread.id, thread.title ?? thread.titleFallback ?? thread.id);
      }
    }
    const previewBudget = args.withPreview ? Math.min(PREVIEW_MAX_CHATS, forks.length) : 0;
    const previews = new Map<string, string | null>();
    if (previewBudget > 0) {
      await mapLimit(forks.slice(0, previewBudget), PREVIEW_CONCURRENCY, async (fork) => {
        try {
          const output = await bb.sdk.threads.output({ threadId: fork.id });
          previews.set(fork.id, output.output);
        } catch {
          previews.set(fork.id, null);
        }
      });
    }
    const timelineCache = new Map<string, CachedTimeline>();
    const chats: SideChat[] = [];
    for (let i = 0; i < forks.length; i++) {
      chats.push(
        await toSideChat(forks[i], {
          withPreview: i < previewBudget,
          resolveAnchors: args.resolveAnchors,
          sourceTitles,
          timelineCache,
          previews,
        }),
      );
    }
    return chats;
  }

  async function requireSideChat(threadId: string) {
    const thread = await bb.sdk.threads.get({ threadId });
    if (!isSideChatFork(thread) || thread.sourceThreadId === null) {
      throw new Error(`Thread ${threadId} is not a side chat`);
    }
    return thread as typeof thread & { sourceThreadId: string };
  }

  async function promote(input: {
    threadId: string;
    mode: "root" | "child";
    parentThreadId?: string;
    sectionId?: string | null;
  }): Promise<SideChat> {
    const fork = await requireSideChat(input.threadId);
    let parentThreadId: string | null = null;
    if (input.mode === "child") {
      parentThreadId = input.parentThreadId ?? fork.sourceThreadId;
      if (parentThreadId === input.threadId) {
        throw new Error("A side chat cannot be its own parent");
      }
      const parent = await bb.sdk.threads.get({ threadId: parentThreadId });
      if (parent.projectId !== fork.projectId) {
        throw new Error("The parent thread must be in the same project");
      }
      const descendants = await bb.sdk.threads.experimental_listDescendants({
        threadIds: [input.threadId],
        includeArchived: true,
        includeHidden: true,
      });
      const below =
        descendants.threads.find((entry) => entry.threadId === input.threadId)
          ?.descendantIds ?? [];
      if (below.includes(parentThreadId)) {
        throw new Error("The parent thread is below this side chat");
      }
    }
    await bb.sdk.threads.update({
      threadId: input.threadId,
      visibility: "visible",
      parentThreadId,
      ...(input.sectionId !== undefined ? { sectionId: input.sectionId } : {}),
    });
    invalidate(input.threadId, fork.sourceThreadId, parentThreadId);
    const chat = await loadSingleSideChat(input.threadId);
    if (chat === null) throw new Error("Side chat disappeared after promote");
    return chat;
  }

  async function demote(threadId: string): Promise<SideChat> {
    const fork = await requireSideChat(threadId);
    await bb.sdk.threads.update({
      threadId,
      visibility: "hidden",
      parentThreadId: null,
    });
    invalidate(threadId, fork.sourceThreadId, fork.parentThreadId);
    const chat = await loadSingleSideChat(threadId);
    if (chat === null) throw new Error("Side chat disappeared after demote");
    return chat;
  }

  async function setArchived(
    threadId: string,
    archived: boolean,
  ): Promise<SideChat> {
    const fork = await requireSideChat(threadId);
    if (archived) await bb.sdk.threads.archive({ threadId });
    else await bb.sdk.threads.unarchive({ threadId });
    invalidate(threadId, fork.sourceThreadId, fork.parentThreadId);
    const chat = await loadSingleSideChat(threadId);
    if (chat === null) {
      throw new Error(
        archived ? "Side chat disappeared after archive" : "Side chat disappeared after unarchive",
      );
    }
    return chat;
  }

  async function deleteChat(threadId: string): Promise<{ threadId: string }> {
    const fork = await requireSideChat(threadId);
    await bb.sdk.threads.delete({ threadId, childThreadsConfirmed: true });
    invalidate(threadId, fork.sourceThreadId, fork.parentThreadId);
    deleteAnchorStmt.run(threadId);
    shallowAnchors.delete(threadId);
    return { threadId };
  }

  bb.rpc.register(rpcContract, {
    list: async ({ threadId }) => ({
      chats: await listChats({
        sourceThreadId: threadId,
        includeArchived: true,
        withPreview: true,
        resolveAnchors: true,
      }),
    }),
    listAll: async ({ projectId, includeArchived }) => ({
      chats: await listChats({
        projectId,
        includeArchived,
        withPreview: false,
        resolveAnchors: false,
      }),
    }),
    facts: async ({ keys }) => {
      const result: Record<string, SideChatFacts> = {};
      if (keys.length === 0) return result;
      const uniqueKeys = [...new Set(keys)];
      const [threads, counts] = await Promise.all([
        (async () => {
          const loaded: Awaited<ReturnType<typeof bb.sdk.threads.list>> = [];
          for (let i = 0; i < uniqueKeys.length; i += 200) {
            const page = await bb.sdk.threads.list({
              threadIds: uniqueKeys.slice(i, i + 200),
              includeHidden: true,
              limit: 200,
            });
            loaded.push(...page);
          }
          return loaded;
        })(),
        // Side chats per source thread, archived included: the thread keeps its
        // panel tab while an archived chat can still be restored from it.
        getForkCounts(),
      ]);
      const byId = new Map(threads.map((thread) => [thread.id, thread]));
      for (const key of keys) {
        const thread = byId.get(key);
        if (thread === undefined) {
          result[key] = {
            isSideChat: false,
            promoted: false,
            sourceThreadId: null,
            sideChatCount: 0,
          };
          continue;
        }
        const isSideChat = isSideChatFork(thread);
        result[key] = {
          isSideChat,
          promoted: isSideChat && thread.visibility === "visible",
          sourceThreadId: isSideChat ? thread.sourceThreadId : null,
          sideChatCount: counts.get(key) ?? 0,
        };
      }
      return result;
    },
    promote: async (input) => ({ chat: await promote(input) }),
    demote: async ({ threadId }) => ({ chat: await demote(threadId) }),
    archive: async ({ threadId }) => ({ chat: await setArchived(threadId, true) }),
    unarchive: async ({ threadId }) => ({ chat: await setArchived(threadId, false) }),
    deleteChat: async ({ threadId }) => deleteChat(threadId),
    create: async ({ sourceThreadId }) => {
      const created = await bb.sdk.plugins.callRpc({
        pluginId: CORE_PLUGIN_ID,
        method: "createSideChat",
        input: { sourceThreadId, anchorText: "" },
        outputSchema: z.object({ threadId: z.string() }),
      });
      invalidate(created.threadId, sourceThreadId);
      return created;
    },
  });

  // Keep every read current: fork lifecycle, status changes, and re-parenting
  // all invalidate the source thread's tag plus the global list.
  bb.events.on("thread.created", ({ thread }) => {
    if (isSideChatFork(thread)) invalidate(thread.id, thread.sourceThreadId);
  });
  for (const event of ["thread.archived", "thread.deleted", "thread.unarchived"] as const) {
    bb.events.on(event, ({ thread }) => {
      if (isSideChatFork(thread)) {
        invalidate(thread.id, thread.sourceThreadId, thread.parentThreadId);
      } else {
        // A source thread's cascade can archive its forks; refresh its tag too.
        invalidate(thread.id);
      }
      if (event === "thread.deleted" && isSideChatFork(thread)) {
        deleteAnchorStmt.run(thread.id);
        shallowAnchors.delete(thread.id);
      }
    });
  }
  for (const event of ["thread.active", "thread.idle", "thread.failed"] as const) {
    bb.events.on(event, ({ thread }) => {
      if (isSideChatFork(thread)) invalidate(thread.id, thread.sourceThreadId);
    });
  }
  bb.events.on("experimental_thread.parentChanged", ({ thread, previousParentThreadId }) => {
    invalidate(thread.id, thread.sourceThreadId, previousParentThreadId);
  });

  // CLI: the same operations from a shell, for agents and scripts.
  const usage = [
    "Usage:",
    "  bb side-chat-keeper list [--thread <id>] [--project <id>] [--archived] [--json]",
    "  bb side-chat-keeper promote <thread-id> [--child] [--parent <id>] [--section <id>] [--json]",
    "  bb side-chat-keeper demote <thread-id> [--json]",
    "  bb side-chat-keeper archive <thread-id> [--json]",
    "  bb side-chat-keeper unarchive <thread-id> [--json]",
    "  bb side-chat-keeper delete <thread-id> [--json]",
  ].join("\n");
  function flag(argv: string[], name: string): string | undefined {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  }
  function formatChat(chat: SideChat): string {
    const marks = [
      chat.archived ? "archived" : null,
      chat.promoted ? "in thread list" : null,
      chat.status,
    ].filter(Boolean);
    return `${chat.threadId}  ${chat.title}  [${marks.join(", ")}]  source ${chat.sourceThreadId}`;
  }
  bb.cli.register({
    name: "side-chat-keeper",
    summary: "List, move, archive, and delete side chats",
    commands: [
      {
        name: "list",
        summary: "List side chats",
        usage: "bb side-chat-keeper list [--thread <id>] [--project <id>] [--archived] [--json]",
      },
      {
        name: "promote",
        summary: "Move a side chat into the main thread list",
        usage: "bb side-chat-keeper promote <thread-id> [--child] [--parent <id>] [--section <id>] [--json]",
      },
      {
        name: "demote",
        summary: "Return a side chat to the side panel",
        usage: "bb side-chat-keeper demote <thread-id> [--json]",
      },
      {
        name: "archive",
        summary: "Archive a side chat",
        usage: "bb side-chat-keeper archive <thread-id> [--json]",
      },
      {
        name: "unarchive",
        summary: "Restore an archived side chat",
        usage: "bb side-chat-keeper unarchive <thread-id> [--json]",
      },
      {
        name: "delete",
        summary: "Delete a side chat for good",
        usage: "bb side-chat-keeper delete <thread-id> [--json]",
      },
    ],
    async run(argv) {
      const json = argv.includes("--json");
      const args = argv.filter((arg) => arg !== "--json");
      const [command] = args;
      const reply = (value: unknown, text: string) => ({
        exitCode: 0,
        stdout: json ? JSON.stringify(value) : text,
      });
      switch (command) {
        case undefined:
        case "help":
        case "--help":
          return { exitCode: 0, stdout: usage };
        case "list": {
          const threadId = flag(args, "--thread");
          const projectId = flag(args, "--project");
          const chats = await listChats({
            ...(threadId ? { sourceThreadId: threadId } : {}),
            projectId: projectId ?? null,
            includeArchived: argv.includes("--archived"),
            withPreview: false,
            resolveAnchors: true,
          });
          return reply(
            chats,
            chats.length === 0 ? "No side chats." : chats.map(formatChat).join("\n"),
          );
        }
        case "promote": {
          const threadId = args[1];
          if (threadId === undefined || threadId.startsWith("--")) break;
          const parentThreadId = flag(args, "--parent");
          const sectionId = flag(args, "--section");
          const chat = await promote({
            threadId,
            mode: argv.includes("--child") || parentThreadId !== undefined ? "child" : "root",
            ...(parentThreadId !== undefined ? { parentThreadId } : {}),
            ...(sectionId !== undefined ? { sectionId } : {}),
          });
          return reply(chat, `Promoted ${formatChat(chat)}`);
        }
        case "demote": {
          const threadId = args[1];
          if (threadId === undefined || threadId.startsWith("--")) break;
          const chat = await demote(threadId);
          return reply(chat, `Demoted ${formatChat(chat)}`);
        }
        case "archive":
        case "unarchive": {
          const threadId = args[1];
          if (threadId === undefined || threadId.startsWith("--")) break;
          const chat = await setArchived(threadId, command === "archive");
          return reply(
            chat,
            `${command === "archive" ? "Archived" : "Restored"} ${formatChat(chat)}`,
          );
        }
        case "delete": {
          const threadId = args[1];
          if (threadId === undefined || threadId.startsWith("--")) break;
          await deleteChat(threadId);
          return reply({ threadId, deleted: true }, `Deleted ${threadId}`);
        }
      }
      return { exitCode: 1, stderr: usage };
    },
  });

  bb.onDispose(() => {
    bb.log.info("disposed");
  });
}