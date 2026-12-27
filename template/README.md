# Plugin template

1. Copy this folder into a repo of your own.
2. In `plugin.json`, set `id` (lower case, dashes), `name`, `author` and `description`. This one is a shape, which needs no
   permission. For a tool with a panel, leave `kind` out and list the `permissions` your code needs
   ([docs/api.md](../docs/api.md#permissions)). Ask for as little as you can: the player sees the list before loading it.
3. Write your plugin in `main.js`, using the `blockbrush` global ([docs/api.md](../docs/api.md#your-first-plugin) starts with this one). It runs in a
   Worker: no page, no `document`, no network.
4. Load it in Blockbrush: Plugins › Load your own, or one by its address. **From this computer…** takes the two files, and
   that's all a private plugin needs. To give it to others, push it and use the raw address of `plugin.json`, e.g.
   `https://raw.githubusercontent.com/you/your-repo/<commit>/plugin.json`. A github.com page address works too:
   Blockbrush turns it into the raw one.

While developing, run a local server in the folder and open Blockbrush with `?debug`: it then also loads plugins from
`http://localhost`, and shows your plugin's errors and `log` notes.
