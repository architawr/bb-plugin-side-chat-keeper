Keep a todo list beside the work it belongs to, in the sidebar and in
your agent threads.

## What you get

- An **Example todos** page in the left sidebar that adds, completes, and
  removes todos.
- A `bb side-chat-keeper` command that does the same from a terminal.
- Live updates, so a change made in one place reaches every open page at once.

## How it works

The todos live in this plugin's own storage on the BB server, one list per
installation. Nothing leaves the machine, and the plugin needs no account, API
key, or external service.

## For agents

The bundled skill tells an agent to read the list with `bb side-chat-keeper list`, add
one todo at a time with `bb side-chat-keeper add`, and close finished work with
`bb side-chat-keeper done`.
