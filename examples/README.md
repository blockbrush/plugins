# Examples

Small plugins of our own, to read and copy. Each folder is a whole plugin: `plugin.json` and `main.js`.

| Plugin | Shows | Asks for |
|---|---|---|
| [explosion](explosion/) | a click tool: rings round the block under the pointer, reads the blocks round a click, erases and changes blocks as one undo step, a command to copy | `read-clicks`, `change-blocks` |
| [who-can-spawn](who-can-spawn/) | a click tool that explains: reads the blocks round a click, works out the light, marks spots in the view, a long list of choices in groups, settings that show only when they matter, follows changes to the build | `read-clicks` |
| [spiral-stairs](spiral-stairs/) | a shape for the Shape tool: only settings and the blocks they make, going up or down from the side clicked, clearing its way or filling in only where it's empty | `change-blocks` |
| [block-stats](block-stats/) | a tool for the selection: reads it, follows its changes, shows the result in a list, and replaces the block picked in it, or takes it out | `read-selection`, `change-blocks` |
| [build-up](build-up/) | a plugin for Video mode: reads the timeline and its objects, adds motions and camera keys as one undo step, and takes its own away again | `edit-timeline` |
| [camera-shots](camera-shots/) | camera moves worked out from the box round what's filmed and the side the player looks from, one after another, cut or glided to, leaving the player's own keys alone | `edit-timeline` |
| [take-apart](take-apart/) | moves that add up and end exactly where they began, objects taking turns, a camera that makes room for it | `edit-timeline` |
| [alive](alive/) | movements in whole rounds, so a looping video has no jump, for the object picked in Scene or for all of them | `edit-timeline` |
| [bounce](bounce/) | a motion: a function of time for the whole object, squashed about its feet, as long as its bar | |
| [shake](shake/) | a motion that never looks like a pattern, and begins and ends at rest | |
| [orbit](orbit/) | a motion round the point the player sets in the view, or one of its own | |
| [crumble](crumble/) | a motion block by block: a few moments with a pace for each block, and the same backwards | |

The reviewed ones are listed in `index.json`. To try a change of yours, run `node scripts/serve.js` and open Blockbrush with
`?debug&plugins=http://localhost:8910/index.json`.
