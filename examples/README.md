# Examples

Small plugins of our own, to read and copy. Each folder is a whole plugin: `plugin.json` and `main.js`.

| Plugin | Shows | Asks for |
|---|---|---|
| [explosion](explosion/) | a click tool: rings round the block under the pointer, reads the blocks round a click, erases and changes blocks as one undo step, a command to copy | `read-clicks`, `change-blocks` |
| [who-can-spawn](who-can-spawn/) | a click tool that explains: reads the blocks round a click, works out the light, marks spots in the view, a long list of choices in groups, settings that show only when they matter, follows changes to the build | `read-clicks` |
| [redstone-tester](redstone-tester/) | a simulation in the view: other blocks shown in place of the build's with `view.look`, a clock of its own, clicks that use what's there, a big table packed into one script. Made from the files in `scripts/redstone` by `node scripts/redstone/build.js` | `read-build`, `read-selection`, `read-clicks` |
| [spiral-stairs](spiral-stairs/) | a shape for the Shape tool: only settings and the blocks they make, going up or down from the side clicked, clearing its way or filling in only where it's empty | `change-blocks` |
| [scatter](scatter/) | a brush for Build and Paint: only settings and the blocks round one spot, in variants that take turns, spaced so a stroke comes out even | |
| [floor-plan](floor-plan/) | a tool that reads a text file the player picks and builds it: an object changed again while a slider is dragged, a place found beside the other objects, block names looked up, settings and the last file kept for next time, a file to save | `add-object`, `read-objects` |
| [block-stats](block-stats/) | a tool for the selection: reads it, follows its changes, shows the result in a list, and replaces the block picked in it, or takes it out | `read-selection`, `change-blocks` |
| [build-up](build-up/) | a plugin for Video mode: reads the timeline and its objects, adds motions and camera keys as one undo step, and takes its own away again | `edit-timeline` |
| [camera-shots](camera-shots/) | camera moves worked out from the box round what's filmed and the side the player looks from, one after another, cut or glided to, leaving the player's own keys alone | `edit-timeline` |
| [take-apart](take-apart/) | moves that add up and end exactly where they began, objects taking turns, a camera that makes room for it | `edit-timeline` |
| [alive](alive/) | movements in whole rounds, so a looping video has no jump, for the object picked in Scene or for all of them | `edit-timeline` |
| [motion-pack](motion-pack/) | four motions in one plugin. Bounce, Shake and Orbit move the whole object, Crumble each block | |

The reviewed ones are listed in `index.json`. To try a change of yours, run `node scripts/serve.js` and open Blockbrush with
`?debug&plugins=http://localhost:8910/index.json`.
