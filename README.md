# bb-plugin-side-chat-keeper

Side chats are hidden forks that reply to one message of a thread. BB keeps
their panel tabs only in the client, so closing one loses the way back. This
plugin keeps them reachable, gives them a list at the thread and message level,
and moves them between the side panel and the main thread list.

## What it adds

- **Side chats tab** in every thread's side panel that has side chats: grouped
  by the message each chat replies to, newest activity first, archived chats
  collapsed, and **New** to start one from the thread tip.
- **A chip beside messages** that have side chats. The chip opens a menu listing
  each chat, so a closed chat reopens in one click.
- **Move to thread list** from any row or the chat tab: as a standalone thread,
  as a child of the source thread, or by drag and drop. Drag any row onto the
  real thread sidebar: the row under the cursor highlights, a thread nests the
  chat under it, a section files it there, a project makes it a root thread, and
  dropping back on the panel returns it. Both moves offer Undo.
- **Archive and delete** from the row and the chat header, with an Undo toast for
  archiving and a confirmation for deleting.
- **Thread menus** show `Side chats (N)` for a source thread, and a
  `Side chat · In the thread list` entry for a promoted chat (open its source or
  return it to the panel).
- **Side chats page** in the left sidebar: every side chat across projects,
  grouped by its source thread, with search, a project filter, and archived
  toggle.
- **Row badge** (`SC`) on promoted side chats when row metadata is enabled.

## How it works

- Forks are found through `bb.sdk.threads.list` with
  `originKind: "fork"`, `originPluginId: "side-chat"`.
- The quote each chat replies to is read from the fork's seed
  (`client/turn/requested`) and matched against the source thread's timeline.
  Matches are cached in this plugin's SQLite storage, so the first panel open is
  the only slow one.
- Promotion is `threads.update({ visibility: "visible", parentThreadId })`;
  demotion sets `visibility: "hidden"` and clears the parent. Nothing in BB's
  core is patched, and promoted chats are no longer hidden, so the bundled
  plugin's 24-hour empty-fork cleanup leaves them alone.
- Realtime signals (`thread.created`, archive/delete, status changes, parent
  changes) invalidate the RPC tags, so every open surface stays current.

## CLI

```
bb side-chat-keeper list [--thread <id>] [--project <id>] [--archived] [--json]
bb side-chat-keeper promote <chat-id> [--child] [--parent <id>] [--section <id>] [--json]
bb side-chat-keeper demote <chat-id> [--json]
bb side-chat-keeper archive <chat-id> [--json]
bb side-chat-keeper unarchive <chat-id> [--json]
bb side-chat-keeper delete <chat-id> [--json]
```

`skills/side-chats/SKILL.md` teaches agents the same commands.

## Limitations

- Side chats move only within their source project; neither the SDK nor the
  server API can change a fork's project.
- The sidebar's own pointer drag is not reachable from a plugin, so a side-chat
  drag is drawn by this plugin — but it lands on the host's own rows: the target
  thread, section, or project is highlighted in place, and the cursor, ghost,
  and drop meanings match the sidebar.
- A chat whose anchor message was pruned from the source thread still lists and
  reopens; it is grouped under its quoted text instead of a message chip.

## Development

```
npm install
bb plugin build
bb plugin install . --yes
```

`server.ts` and `rpc-contract.ts` hold the backend and the shared contract;
`app.tsx` registers the surfaces; `components/` and `lib/` hold the UI.
