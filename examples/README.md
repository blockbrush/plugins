# Examples

Small plugins of our own, to read and copy. Each folder is a whole plugin: `plugin.json` and `main.js`.

| Plugin | Shows | Asks for |
|---|---|---|
| [explosion](explosion/) | a click tool: rings round the block under the pointer, reads the blocks round a click, erases and changes blocks as one undo step, a command to copy | `read-clicks`, `change-blocks` |
| [who-can-spawn](who-can-spawn/) | a click tool that explains: reads the blocks round a click, works out the light, marks spots in the view, a long list of choices in groups, settings that show only when they matter, follows changes to the build | `read-clicks` |
| [spiral-stairs](spiral-stairs/) | a generator you place with a click: reads what stands there, clears the way, adds the staircase as one object, and changes it where it stands as its settings change (`carve`, `replace`, a `live` slider), or later when it's picked again (`data`, `object.open`) | `read-clicks`, `add-object`, `change-blocks` |
| [block-stats](block-stats/) | a tool for the selection: reads it, follows its changes, shows the result in a list, and replaces the block picked in it, or takes it out | `read-selection`, `change-blocks` |

All four are listed in `index.json`. To try a change of yours, run `node scripts/serve.js` and open Blockbrush with
`?debug&plugins=http://localhost:8910/index.json`.
