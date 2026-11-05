# Plugin API (draft)

Nothing here is built yet. This is the shape the API is meant to take, to be settled when Blockbrush gets
plugins.

## Principles

- **Sandboxed.** A plugin runs in a sandboxed iframe or worker. It can't touch the page, the player's saved
  builds, other sites or the network.
- **Messages only.** The plugin and Blockbrush talk by `postMessage`: the plugin sends
  `{ id, call, args }`, Blockbrush answers `{ id, result }` or `{ id, error }`. Every call is checked.
- **Asks first.** Anything that changes the build or hands data out asks the player, once per plugin, for
  the permissions its `plugin.json` names.
- **Undo works.** A change a plugin makes is one undo step, named after the plugin.

## Permissions (proposed)

| Permission | Lets the plugin |
|---|---|
| `read-selection` | read the selected blocks |
| `read-build` | read every block in the open build |
| `edit-build` | add, change and remove blocks (one undo step per call) |
| `ui-panel` | show a small panel of its own |
| `download` | offer the player a file to save |

## Calls (proposed)

To be written with the API. The template's `main.js` shows the message pattern.
