---
name: side-chats
description: List a thread's side chats and move one between the side panel and the main thread list with the `bb side-chat-keeper` CLI. Use when the user asks what side chats exist, wants a closed side chat reopened or found, or wants a side chat promoted to a normal thread (standalone or as a child) or returned to the side panel.
---

# Side chats

A side chat is a hidden fork thread created by BB's bundled `side-chat` plugin:
it replies to one message of a source thread and lives in that thread's side
panel. Its panel tab is client-only, so closing it used to lose the way back.
This plugin indexes those forks and can move them into the main thread list and
back.

## Commands

| Command | Effect |
| --- | --- |
| `bb side-chat-keeper list` | Every side chat, newest activity first. |
| `bb side-chat-keeper list --thread <id>` | Side chats of one source thread. |
| `bb side-chat-keeper list --project <id>` | Side chats of one project. |
| `bb side-chat-keeper list --archived` | Include archived side chats. |
| `bb side-chat-keeper promote <chat-id>` | Move a side chat to the thread list as a standalone thread. |
| `bb side-chat-keeper promote <chat-id> --child` | Move it in as a child of its source thread. |
| `bb side-chat-keeper promote <chat-id> --parent <thread-id>` | Move it in under another thread of the same project. |
| `bb side-chat-keeper promote <chat-id> --section <section-id>` | File the promoted thread in a section. |
| `bb side-chat-keeper demote <chat-id>` | Return a promoted side chat to the side panel. |
| `bb side-chat-keeper archive <chat-id>` | Archive a side chat; `unarchive` restores it. |
| `bb side-chat-keeper delete <chat-id>` | Delete a side chat and its messages for good. |

Add `--json` when the output drives code. Each row prints the chat id, its
title, its state (`archived`, `in thread list`, status), and its source thread
id. JSON rows also carry `anchorMessageId` (the message the chat replies to),
`promoted`, `parentThreadId`, and `sectionId`.

## Procedure

1. Run `bb side-chat-keeper list --thread <source-thread-id>` before changing
   anything. Use ids it prints; never guess a chat id.
2. To make a chat a normal thread, promote it. Prefer `--child` when the user
   wants it to stay under the conversation it came from; use no flag for a
   standalone entry in the project's thread list.
3. To undo, run `demote` with the same id. A demoted chat disappears from the
   thread list and is reachable again from the source thread's **Side chats**
   tab and the message's side-chat chip.
4. Promotion never moves a chat to another project, and archiving the source
   thread archives its side chats. Say so when it matters.
5. `archive` is reversible with `unarchive`; `delete` is permanent and also
   removes the messages, so use it only when the user asked for it by name.

## Notes

- `create` is not exposed through the CLI; start a side chat from a message
  with **Reply in side chat** or from the **Side chats** tab's **New** button.
- Anchor resolution reads the seed text the fork was created with. A chat
  started from the thread tip has no anchor; that is normal.
