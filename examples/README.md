# Examples

Small plugins of our own, to read and copy. Each folder is a whole plugin: `plugin.json` and `main.js`.

| Plugin | Shows | Asks for |
|---|---|---|
| [explosion](explosion/) | a click tool: rings round the block under the pointer, reads the blocks round a click, erases and changes blocks as one undo step, a command to copy | `read-clicks`, `change-blocks` |
| [who-can-spawn](who-can-spawn/) | a click tool that explains: reads the blocks round a click, works out the light, marks spots in the view, a long list of choices in groups, follows changes to the build | `read-clicks` |
| [spiral-stairs](spiral-stairs/) | a generator: a panel of settings, blocks worked out in the plugin, added as one new object | `add-object` |
| [block-stats](block-stats/) | a read-only tool: reads the selection, follows its changes, shows the result in a list | `read-selection` |

All four are listed in `index.json`. To try a change of yours, run `node scripts/serve.js` and open Blockbrush with
`?debug&plugins=http://localhost:8910/index.json`.
