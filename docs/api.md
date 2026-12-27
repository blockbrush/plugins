# Plugin API, version 1

What a plugin can call, and what it gets back. [sandbox.md](sandbox.md) is how Blockbrush keeps plugins sealed off.

- [How a plugin runs](#how-a-plugin-runs)
- [The manifest](#the-manifest-pluginjson)
- [Permissions](#permissions)
- [Messages](#messages)
- [Handshake](#handshake)
- [Blocks](#blocks)
- [Calls](#calls)
- [Panels](#panels)
- [Events](#events)
- [Errors](#errors)
- [Limits](#limits)
- [Versions](#versions)

## How a plugin runs

A plugin is two files, on your computer or at an https address: `plugin.json` (what it is and what it asks for) and one script.

1. The player opens Plugins and presses Get on one from the shelf (the reviewed ones, this repo's `index.json`), which
   says what each may do. Or they paste the address of any `plugin.json`, or pick a plugin's two files on their computer; Blockbrush then shows what it asks for and
   loads it only if the player says yes. Either way it keeps a copy, so the plugin works offline. A newer version
   comes once it's reviewed and listed here; for one loaded by its address, once the player checks for an update.
2. When the player runs it, Blockbrush starts the script in a **Worker inside a sandboxed, hidden frame**:
   - It has no access to the page, the player's saved builds, cookies or storage (the frame has an origin of its own
     that matches nothing: `sandbox="allow-scripts"` without `allow-same-origin`).
   - It can't reach the network. `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts` from a URL all fail (the
     frame's Content Security Policy is `connect-src 'none'`).
   - It can't draw anything on screen. A plugin's panel is *described* by the plugin and *drawn* by Blockbrush, in
     Blockbrush's own look, so no plugin can fake a sign-in box or one of Blockbrush's dialogs.
   - It runs on its own thread, so a plugin that loops forever can't freeze Blockbrush; the player can stop it.
3. Blockbrush puts a small client in front of the plugin's code. It gives the plugin one global, `blockbrush`,
   whose calls send [messages](#messages) and return promises. Its full source is [client.js](client.js).
4. The plugin runs until it calls `blockbrush.close()`, the player closes its panel or presses Stop, or the player
   switches to another build.

```js
// main.js: a whole plugin (manifest permissions: ["read-selection"])
(async () => {
  const sel = await blockbrush.selection.read();
  blockbrush.notify(`${sel.count} blocks selected`);
  blockbrush.close();
})();
```

A plugin's script is a classic script, not a module: there's no `import` and no top-level `await`, so async code
goes in a function as above.

## The manifest (`plugin.json`)

```json
{
  "id": "spiral-stairs",
  "name": "Spiral stairs",
  "version": "1.0.0",
  "author": "Kuues",
  "description": "A spiral staircase round a pillar, any size.",
  "api": 1,
  "main": "main.js",
  "permissions": ["add-object"],
  "homepage": "https://github.com/blockbrush/plugins/tree/main/examples/spiral-stairs"
}
```

| Field | Rules |
|---|---|
| `id` | 2–40 characters: lower-case letters, digits and dashes, starting with a letter or digit. Unique in the index. |
| `name` | 1–40 characters, plain text. |
| `version` | `major.minor.patch`, e.g. `1.0.0`. |
| `author` | 1–40 characters, plain text. |
| `description` | up to 200 characters, plain text. |
| `api` | the API version it was written for: `1`. |
| `main` | the script's file name, in the same folder as `plugin.json` (no `/`, no `..`), ending `.js`. |
| `permissions` | a list of [permissions](#permissions), each at most once. May be empty. |
| `icon` | optional, its icon on its tab and panel: a list of up to 12 SVG paths (what goes in `d="…"`, starting with `M`), 1,500 characters in all, on a 24 × 24 grid. Blockbrush draws them as lines 2 wide in the text's own colour, never filled. [Tabler Icons](https://tabler.io/icons) (outline) fit as they are. Without one it's a puzzle piece. |
| `tags` | optional, what it's for: up to 3 of `building`, `terrain`, `decoration`, `farms`, `redstone`, `materials`, `video`. `video` means the same thing can be done in Video mode too (plugins themselves don't run there). |
| `homepage` | optional, an https address (its source, its docs). |

Unknown fields are ignored. The manifest is at most 16 KB, the script at most 512 KB. Both are plain text
(UTF-8). Blockbrush shows names and text as text, never as HTML.

## Permissions

A plugin lists what it needs. A call it didn't list fails with `not-allowed`, even if the player would have said yes.

| Permission | Lets the plugin | The player is asked |
|---|---|---|
| `read-selection` | read the selected blocks ([`selection.read`](#selectionread)) and hear when the selection changes | when loading it: it's in the list the load prompt shows |
| `read-clicks` | take the player's clicks in the view ([`pick.start`](#pickstart)), and read the blocks round a clicked one ([`build.read`](#buildread) with a `box`) | when loading it |
| `read-build` | read every block on show in the open build ([`build.read`](#buildread)) | when loading it |
| `add-object` | add blocks to the build as a new object ([`objects.add`](#objectsadd)) | when loading it |
| `change-blocks` | erase and change blocks in the build ([`build.change`](#buildchange)) | when loading it |

- Loading a plugin is the player's yes to everything it lists. Nothing more is asked when it first reads, adds or
  changes blocks.
- A new version that lists nothing more is taken without a question and keeps the answers as they were. One that wants
  more shows the load prompt again; yes allows the new permissions, and a "Don't allow" given before stays.
- "Ask me again" in the plugin's menu clears its answers. Then `read-build`, `add-object` and `change-blocks` are each
  asked about (Allow / Don't allow) the first time they're used, and that answer is kept.
- So a call can still fail with `denied`: handle it.
- "Don't allow" makes the call fail with `denied`. The plugin can carry on; asking again in the same run fails at once
  with `denied`, without bothering the player. Esc on the question is "not now": `denied` for this run, asked again in
  the next.
- Panels and messages need no permission.
- A plugin never sees the player's other builds, the build's name, files, settings or texture pack.

## Messages

The client handles all of this for you; it's written down so it can be checked and reimplemented.

Every message is a plain object with `bb: 1` (the protocol version) and is sent over a `MessagePort` that Blockbrush
hands to the Worker when it starts. Data is copied (structured clone); typed arrays may be transferred.

**Calls**, plugin to Blockbrush:

```js
{ bb: 1, id: 7, call: "selection.read", args: {} }
```

- `id` is a whole number from 1 to 2³¹ − 1, unique among calls still waiting for an answer.
- `args` is a plain object (`{}` when a call takes nothing).

**Answers**, Blockbrush to plugin, exactly one per call, in any order:

```js
{ bb: 1, id: 7, ok: true,  result: { … } }
{ bb: 1, id: 7, ok: false, error: { code: "denied", message: "The player didn't allow reading the whole build" } }
```

**Notes**, plugin to Blockbrush, with no `id` and no answer: `ready`, `pong`, `log` (below) and `close`.

**Events**, Blockbrush to plugin, with no answer:

```js
{ bb: 1, event: "panel.button", data: { id: "build", values: { … } } }
```

Anything else (no `bb: 1`, an unknown `call`, `args` that isn't a plain object) is answered with `bad-message` when it
has a usable `id`, and dropped otherwise. Ten bad messages in a run stop the plugin, and so do 2,000 messages of any
kind within a second.

## Handshake

1. Blockbrush starts the Worker and sends the port. Over it comes the first event, `hello`:

   ```js
   { bb: 1, event: "hello", data: {
       api: 1,                            // the newest API version this Blockbrush speaks
       granted: ["read-selection"],       // permissions listed and not refused so far
       mcVersion: "26.3",                 // the Java version picked in the Download menu, newest of its run
       limits: { … }                      // see Limits
   } }
   ```

2. The plugin answers with the note `{ bb: 1, call: "ready", args: { api: 1 } }`. The client sends it for you.
3. If `ready` doesn't come within 5 seconds, the plugin is stopped ("didn't start").

Calls sent before `hello` arrives are held by the client and sent after `ready`. Blockbrush answers no call before
`ready`.

A plugin whose manifest says `api` higher than Blockbrush's is never started: the player sees "needs a newer
Blockbrush".

**Staying in touch:** while a plugin runs, Blockbrush sends `{ event: "ping", data: { n } }` every 5 seconds and the
client answers `{ call: "pong", args: { n } }`. With no pong for 30 seconds the player is asked "<name> isn't
responding: Stop / Wait". A plugin busy with a long loop is never stopped without asking.

**Errors in the plugin:** the client sends uncaught errors as the note `{ call: "log", args: { level: "error", text } }`.
Blockbrush shows the first one to the player ("<name> hit an error: …") and the rest only with `?debug`. For a plugin of the
player's own, **Make a plugin** lists them all under its code, each with its line. A call that fails and isn't caught
counts as one, with the line it was called from.

**Console lines** (`console.log`, `info`, `warn`, `error`) go along as `{ call: "log", args: { level: "console", text } }`, at most 100 a
second, and show in the same place.

## Blocks

Blocks go in and out in one shape:

```js
{
  palette: ["minecraft:stone", "minecraft:oak_stairs[facing=east,half=bottom,shape=straight]"],
  xyz: Int32Array.of(0, 0, 0,   1, 0, 0,   1, 1, 0),   // x, y, z for each block
  ids: Uint16Array.of(0, 0, 1)                         // each block's place in the palette
}
```

- Block names are Java block states, in the names of the newest game version Blockbrush knows (`short_grass`, not
  `grass`). `minecraft:` may be left off going in; it's always there coming out.
- A name without `[…]` is the block's default state (what the game places with no properties set). Coming out,
  Blockbrush lists only the properties that change how a block looks (and `waterlogged=true`).
- Coordinates are in blocks. **x** is east, **y** up, **z** south, as in the game.
- `xyz` and `ids` may be plain arrays going in; coming out they're always `Int32Array` and `Uint16Array`.
- Blockbrush's own extras aren't part of v1: writing on signs, banner patterns and cushions are left out when reading
  and can't be added.

The client has two helpers for this shape (see [client.js](client.js)):

```js
const b = blockbrush.blocks();           // a builder
b.set(0, 0, 0, "minecraft:stone");       // a later set() of the same spot replaces the earlier
b.erase(1, 0, 0);                        // air: for build.change, that spot's block goes
b.count;                                 // blocks so far
const blocks = b.done();                 // { palette, xyz, ids }

blockbrush.eachBlock(blocks, (x, y, z, name) => { … });
```

## Calls

Each is shown as the client call, then the raw `call` name. Every call returns a promise that rejects with a
`BlockbrushError` (`err.code`, `err.message`) on failure.

### `info`

`blockbrush.info()` → `call: "info"`, no args. Needs no permission.

```js
{ api: 1, granted: ["read-selection"], mcVersion: "26.3", limits: { … } }
```

`granted` drops a permission once the player has said "Don't allow" to it.

### `selection.read`

`blockbrush.selection.read()` → `call: "selection.read"`, no args. Needs `read-selection`.

```js
{
  from: "blocks",                          // "blocks": blocks picked with the Select tool
                                           // "objects": no blocks picked, so every block of the selected objects
                                           // "none": nothing selected
  count: 812,
  bounds: { min: [-4, 0, -4], max: [4, 23, 4] },   // null when count is 0
  blocks: { palette, xyz, ids }            // in the build's own coordinates (the ground grid's 0,0,0)
}
```

Only blocks on show count: hidden objects and layers are left out, and so are blocks cut away by the levels slider.
The blocks are what the player sees: paint, erasing, stair corners and fence joins included.

### `build.read`

`blockbrush.build.read()` → `call: "build.read"`, no args. Needs `read-build`; can fail with `denied`.

The same answer as `selection.read`, with `from: "build"`, for every block on show in the open build.

`blockbrush.build.read({ box: { min: [x, y, z], max: [x, y, z] } })` gives only the blocks inside that box, both
corners included. `without: uid` (an object of yours, added with `data`) reads the build as if that object had never been put there, what
was carved for it back in place. A box that stays within `clickReach` (64) blocks of a block the player clicked in this run needs only
`read-clicks`, and asks nothing. Any other box needs `read-build`.

`cut: true`, beside `box` or alone, also gives the blocks the levels slider hides: a farm cut open to look into still has
its roof. Hidden objects and layers stay left out.

### `build.change`

`blockbrush.build.change({ blocks, say, name })` → `call: "build.change"`. Needs `change-blocks`; can fail with `denied`.

| Argument | |
|---|---|
| `blocks` | `{ palette, xyz, ids }` in the build's own coordinates, at most `maxChange` (100,000) of them. When a spot is given twice, the later one wins. |
| `say` | what it did, for History: "<plugin name>: <say>". Up to 60 characters. |
| `name` | the name in Layers for the object that holds blocks put in empty spots (by default the plugin's name). |

What happens at each spot:

- **Air** (`b.erase(x, y, z)`) erases the block there. Where objects overlap, all of them lose it, and a door or bed
  goes with its other half.
- **A block on a block** changes that block, as painting it would; it stays part of its object.
- **A block in an empty spot** is added, to one object of the plugin's own.

```js
{ erased: 51, changed: 4, added: 12, skipped: 0 }
```

`skipped` counts the blocks left alone, because the player's own tools would leave them alone too: blocks of locked
objects, blocks cut away by the levels slider, and, while the player has blocks selected, everything outside that
selection. The whole call is **one undo step**. It fails with `bad-block`, `busy` and `too-big` as `objects.add` does.

### `view.mark`

`blockbrush.view.mark({ marks, through })` → `call: "view.mark"`. Needs no permission: it only draws, over the build.

```js
blockbrush.view.mark({ marks: {
  palette: [{ color: "#37c25a" }, { color: "#e5484d", shape: "cross" }],
  xyz: Int32Array.of(4, 1, 2,  5, 1, 2),   // in the build's own coordinates
  ids: Uint16Array.of(0, 1)                // each mark's place in the palette
} });
```

| Argument | |
|---|---|
| `marks` | `{ palette, xyz, ids }`, as blocks are, at most `maxMarks` (50,000). Left out, or with none in it: the marks go. |
| `through` | `true`: marks behind blocks show faintly too. |

A look in the palette (256 at most) is `{ color, shape, up }`: `color` as `"#rrggbb"`, `shape` one of `"floor"` (a tile on the
bottom of that space; the default), `"cross"` (the same with a cross on it) and `"box"` (a frame round the whole space), and
`up`, 0 to 1, how far above the bottom a tile lies (on top of a carpet or a slab standing there).

Each plugin has one set: the next call replaces it. Marks are not blocks: they're never in a download, a photo or a video, they
make no undo step, and they go when the plugin stops or another build opens. Answers `{ count }`. Use shapes as well as colours to
tell marks apart: not everyone sees red and green as different.

### `pick.start`

`blockbrush.pick.start({ radius, ground, hint })` → `call: "pick.start"`. Needs `read-clicks`, and a panel on screen (the
player turns clicks on and off with a button there). Answers `{ on }`.

| Argument | |
|---|---|
| `radius` | 0 to 32: the size of the rings drawn round the block under the pointer, to show how far a click reaches. 0 (the default): only the block's outline. |
| `ground` | `true`: a click on empty ground counts too. |
| `hint` | up to 80 characters, shown over the view: "<plugin name>: <hint>. Esc stops." |

From then on a click on the build sends the event `pick.block`; a drag still turns the view. Call it again to change
the radius or the hint. It ends with `pick.stop()`, or when the player presses Esc, takes another tool or opens Photo
mode or Walk inside (the event `pick.end` says which). Once the player has ended it, only the player can turn it on
again: `pick.start` then keeps the new settings and answers `{ on: false }`.

### `pick.stop`

`blockbrush.pick.stop()` → `call: "pick.stop"`, no args. Needs `read-clicks`.

### `objects.add`

`blockbrush.objects.add({ name, blocks, place, carve, replace, data })` → `call: "objects.add"`. Needs `add-object`; can fail with `denied`.

| Argument | |
|---|---|
| `name` | the object's name in Layers, 1–40 characters of plain text. |
| `blocks` | `{ palette, xyz, ids }`, positions relative to the new object. Air (`air`, `cave_air`, `void_air`) is skipped; when a spot is given twice, the later one wins. |
| `place` | `"beside"` (the default): next to the build, where the player is looking, as Paste puts things. Or `{ at: [x, y, z] }`: the object's `0, 0, 0` goes at that spot in the build's coordinates (e.g. a corner from `selection.read`'s `bounds`). |
| `carve` | `true`: whatever stands in any of its spots is erased first, and air in `blocks` (`b.erase(x, y, z)`) clears a spot too. Needs `place: { at }` and `change-blocks` as well; at most `maxChange` spots. What `build.change` leaves alone stays. |
| `replace` | `true`: this one takes the place of the object you added last, and what that one carved comes back first. For settings that change what's already standing. Fails with `changed` when anything else was done since (or the player undid it). Or the `uid` of an object you made earlier with `data`: it changes where it stands, whatever was built since (see below). |
| `data` | the settings it was made from, a plain object up to 8,000 characters as JSON. They're kept with the object, in the saved build and in project files too, so the player can pick it again later and change it (see below). |

```js
{ uid: 41, count: 296, at: [18, 0, -3],    // the new object, how many blocks it holds, where its 0,0,0 landed
  erased: 0, skipped: 0, replaced: false }  // with carve: blocks cleared and left alone; whether it replaced the last one
```

**Changing one later.** An object added with `data` stays yours to change. When the player selects it while your plugin
runs, clicks it with `pick.start` on, or presses "Change it in <your plugin>" on it, you hear `object.open` with its
`data`: show those settings in your panel, then send the new object with `replace: uid`. The old blocks go, what was
carved for them comes back, the new way is carved, also through what was built since, and the object keeps its place in
Layers, its toggles and what's attached to it. Changes that follow one another are one undo step. It fails with
`changed`, the message saying why, when the object is gone, turned, stretched, locked or reshaped by hand. Its `uid` can
be another one afterwards: use the one in the answer.

- The new object is **one undo step**, with what it carved and however often it was replaced, named "<plugin name>: <name>" in History, and is selected afterwards.
- Every name must be a block the game has (`bad-block`, with the name, when one isn't). Properties a block doesn't
  have are dropped, as the game drops them.
- It fails with `busy` while the player is in the middle of something (dragging, a stroke, Walk inside, Photo mode),
  and with `too-big` when the build would go over its block limit.

### `objects.get`

`blockbrush.objects.get({ uid })` → `call: "objects.get"`. An object of yours that was added with `data`: `{ uid, data, at }`, `at`
being where its `0, 0, 0` is now (the player may have moved it). Needs no permission. Fails with `changed` as `replace` does.

### `panel.show`, `panel.update`, `panel.close`

See [Panels](#panels).

### `notify`

`blockbrush.notify(text, kind)` → `call: "notify"`, `args: { text, kind }`. Needs no permission.

Shows a short message in Blockbrush's usual spot, labelled with the plugin's name. `text` is plain text up to 200
characters; `kind` is `"info"` (default) or `"error"`. Answers `{}`.

### `close`

`blockbrush.close()` → the note `{ bb: 1, call: "close", args: {} }`. The plugin is stopped: its panel closes and the Worker ends. Nothing
is answered. Anything the plugin added stays, like any other object.

## Panels

A plugin can show one small panel. The plugin describes it; Blockbrush draws it as a floating panel with the plugin's
name, a "reviewed" or "not reviewed" mark and a Stop button.

```js
await blockbrush.panel.show({
  title: "Spiral stairs",
  fields: [
    { id: "radius", kind: "slider", label: "Radius", min: 2, max: 16, step: 1, value: 4 },
    { id: "height", kind: "number", label: "Height", min: 4, max: 256, value: 24 },
    { id: "turn",   kind: "choice", label: "Turning", value: "cw",
      options: [{ value: "cw", label: "Clockwise" }, { value: "ccw", label: "Anticlockwise" }] },
    { id: "rail",   kind: "toggle", label: "Railing", value: true },
    { id: "steps",  kind: "block",  label: "Steps", value: "minecraft:oak_stairs", only: "stairs" },
    { id: "tip",    kind: "note",   text: "Seen from above." }
  ],
  buttons: [{ id: "build", label: "Build", primary: true }]
});
```

`panel.show` answers `{ values }` (every field's value by id). Showing again replaces the panel.

**Fields** (at most 40). Every field has an `id` (1–40 characters, unique in the panel) and `kind`. `label` is plain
text up to 40 characters. `hidden: true` leaves it out of the panel; it keeps its value.

| `kind` | Settings | Value |
|---|---|---|
| `number` | `min`, `max`, `step` (default 1) | a number, kept within min…max and on the step |
| `slider` | `min`, `max`, `step` (default 1), `live` (`true`: `panel.change` comes while it's dragged too, not only when let go) | the same |
| `toggle` | | `true` / `false` |
| `choice` | `options`: 2–100 `{ value, label, group }`, value a string up to 40; `group` (optional) puts neighbouring options with the same one under that heading | one of the values |
| `text` | `maxLength` (up to 200, default 40), `placeholder` | a string |
| `block` | `only`: `"any"` (default), `"full"`, `"stairs"`, `"slab"` | a block name, chosen with Blockbrush's block picker. With `optional: true` a tick box beside it switches it off: then the value is `""`, and ticked again it's the block it was. `off: true` starts it switched off, `value` being the block it gets once ticked |
| `blocks` | `only` as for `block`, `max` (1–12, default 8) | a list of block names, at least one: a mix, which the player adds to and takes from |
| `note` | `text` (up to 200) | none: text to read, for tips or a result. Empty text takes no room. |
| `copy` | `text` (up to 1,000) | none: text in a box with a Copy button, for a command or a list to paste elsewhere |
| `list` | `rows`: up to 500 `{ block?, text, value?, id? }`, `pick` (`true`: the player can pick one of the rows that have an `id`, text up to 256) | none: rows to read, a swatch when `block` is a block name. With `pick`: the picked row's `id`, `""` when none is. With `remove: true` too, Delete or Backspace with a row picked sends `panel.remove` |

In a list row, `text` is up to 80 characters and `value` a number or up to 40 characters. Text that's too long is cut,
here and in every other place that shows text.

**Buttons**: up to 4 `{ id, label, primary? }`, along the panel's foot. The panel's Stop button is Blockbrush's own.

`blockbrush.panel.update({ title?, values?, fields?, buttons? })` → `call: "panel.update"`. `values` sets fields' values by id;
each entry of `fields` replaces the field with the same id (e.g. new `rows` for a list), `buttons` all the buttons. Answers
`{ values }`.

`blockbrush.panel.close()` → `call: "panel.close"`. The plugin keeps running without a panel.

The player closing the panel stops the plugin (after the `stopping` event).

## Events

Listen with `blockbrush.on(name, fn)`; `blockbrush.off(name, fn)` stops listening.

| Event | `data` | When |
|---|---|---|
| `panel.change` | `{ id, value, values }` | a field changed. Sliders and number fields send when let go or typed, not on every step. |
| `panel.button` | `{ id, values }` | a button was pressed. |
| `panel.remove` | `{ id, value, values }` | Delete or Backspace with a row picked in a `list` that has `remove`: `value` is the row's `id`. |
| `object.open` | `{ uid, data, at }` | the player picked an object you added with `data` (or an undo gave it other settings): its settings, and where its `0, 0, 0` is. It counts as a click there for `read-clicks`. Listen for it as soon as `panel.show` has answered. |
| `pick.block` | `{ x, y, z, face, block }` | the player clicked a block (after `pick.start`): where it is, the side clicked as `[x, y, z]` pointing out of it (`[0, 1, 0]` is its top) and its name. With `ground`, a click on empty ground gives the spot a block would go, `face` `[0, 1, 0]` and `block` `null`. |
| `pick.end` | `{ why }` | clicks don't come any more: `"player"` (Esc or the panel's button), `"tool"` (another tool, Walk inside, Photo mode, another plugin) or `"stop"` (`pick.stop`). |
| `build.changed` | `{}` | the build changed: by the player, by undo or by a plugin (at most every 500 ms, and never in the middle of a drag). Only with `read-build` or `read-clicks`; read it again for the blocks. |
| `selection.changed` | `{ count }` | the selection changed (at most every 500 ms). Only with `read-selection`; read it again for the blocks. |
| `stopping` | `{ why }` | the plugin is about to be stopped: `"closed"` (panel closed), `"stop"` (Stop pressed), `"build"` (another build opened). The Worker ends 1 second later; calls made meanwhile fail with `stopped`. |

## Errors

| `code` | Means |
|---|---|
| `bad-message` | not a message of this protocol (see Messages). |
| `unknown-call` | no call by that name in this API version. |
| `bad-args` | an argument is missing, of the wrong type or out of range; `message` says which. |
| `not-allowed` | the plugin's manifest doesn't list the permission this call needs. |
| `denied` | the player said "Don't allow". |
| `bad-block` | a block name the game doesn't have; `message` names it. |
| `too-big` | over a size limit, or the build would pass its block limit. |
| `rate-limited` | too many calls too fast; nothing was done, try again a bit later. |
| `changed` | `objects.add` with `replace`: something else was done since your last one, or the object with that `uid` can't be changed any more. |
| `busy` | the player is in the middle of something, or a question to the player is already open. Try again later. |
| `stopped` | the plugin is being stopped. |

## Limits

`hello` and `info()` carry the numbers below as `limits`, so a plugin can read them rather than copy them.

| `limits` key | v1 | |
|---|---|---|
| `maxBlocks` | 1,000,000 | blocks in one read or one `objects.add`; a build holds at most this many in all |
| `maxChange` | 100,000 | blocks in one `build.change` |
| `clickReach` | 64 | how far from a clicked block `read-clicks` lets a plugin read |
| `maxPalette` | 4,096 | different block names in one `{ palette }` |
| `maxNameLength` | 256 | characters in one block name |
| `maxCoord` | 4,096 | relative positions in `objects.add` stay within ±this on each axis |
| `maxMessageBytes` | 32 MB | one message, counting typed arrays and strings |
| `callsPerSecond` | 20 | on average, with bursts up to `burst` |
| `burst` | 40 | |
| `notifySeconds` | 2 | at most one `notify` this often; extra ones fail with `rate-limited` |
| `maxFields` | 40 | fields in a panel |
| `maxRows` | 500 | rows in a `list` field |
| `maxOptions` | 100 | options in a `choice` field |
| `maxMarks` | 50,000 | marks in one `view.mark` |
| `maxText` | 200 | characters in a note, a text field or a message |
| `maxCopy` | 1,000 | characters in a `copy` field |

Timeouts: `ready` within 5 s of starting; 30 s without a `pong` asks the player; the Worker ends 1 s after `stopping`.
Questions to the player have no timeout. One question is open at a time per plugin (a second fails with `busy`), and
one `objects.add` or `build.change` runs at a time.

`objects.add` at an exact spot keeps the object inside the build's area: x and z within ±250,000, y within ±2,048.

## Versions

- `bb: 1` in every message is the protocol version; `api` in the manifest and in `hello` is the API version. They move
  together.
- Within version 1, Blockbrush may add calls, events, field kinds, error codes, `limits` keys and result fields. A
  plugin should ignore fields it doesn't know.
- Anything that would break a version 1 plugin makes version 2. Blockbrush keeps running version 1 plugins alongside.

### Planned, not in v1

- `download`: hand the player a file to save, asked every time.
- Reading objects as objects (names, layers), not only blocks.
- Writing on signs, banners, cushions.
