# Plugin API, version 1

How to write a plugin: the shortest whole one first, then everything there is. [sandbox.md](sandbox.md) is how
Blockbrush keeps plugins sealed off.

- [Your first plugin](#your-first-plugin)
- [Shapes](#shapes)
- [Brushes](#brushes)
- [Motions](#motions)
- [Tools](#tools)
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

## Your first plugin

A shape: something you pick in the Shape tool and put down with a click. Two files in a folder.

`plugin.json`:

```json
{ "id": "ring", "name": "Ring", "version": "1.0.0", "author": "You", "api": 1, "kind": "shape" }
```

`main.js`:

```js
blockbrush.shape({
  fields: [
    { id: "radius", kind: "slider", label: "Radius", min: 2, max: 30, value: 8 },
    { id: "block", kind: "block", label: "Block", value: "stone_bricks" }
  ],
  make({ radius, block }) {
    const b = blockbrush.blocks();
    for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++)
      if (Math.round(Math.hypot(x, z)) === radius) b.set(x, 0, z, block);
    return b;
  }
});
```

In Blockbrush: Plugins (the puzzle piece in the top bar) › Get more › **From this computer…**, and pick both files. Ring is now in the Shape
tool's list, under More. Click somewhere and it's there; move its slider and it changes. That's a whole plugin: Blockbrush
does the rest. Change the code, pick the files again, and it's the new version.

[template/](../template/) is this one, to copy.

## Shapes

A shape is its settings and one function from settings to blocks. With `"kind": "shape"` in `plugin.json`, Blockbrush does:

- its place in the Shape tool's list, with your icon and name;
- its settings, under the bar for the next one and in Properties for one that stands;
- the box that shows its size and place before the click, and the click;
- one undo step for each change, a slider's drag being one;
- **changing it again later**: every one placed keeps its settings, in the saved build and in files. Selected again, whatever
  was built since, its settings are there and change it where it stands;
- clearing what's in its way and putting that back when the shape no longer needs it.

A build opened where your plugin isn't loaded still has all its blocks.

### `blockbrush.shape({ fields, make })`

Call it once, straight away.

- `fields`: its settings, as in [Panels](#panels), all kinds but `list`, `copy` and `file`. Sliders are always live.
- `make(values, { face })`: called with every field's value by its `id`, whenever a setting or the side pointed at
  changes. It may be `async`. The same values must give the same blocks: use a "seed" number field for chance.

**Where it goes:** `0, 0, 0` is the empty spot against the side clicked, where a placed block would go. `face` is that side,
pointing out of the block: `[0, 1, 0]` for a click on top (and on the ground), `[1, 0, 0]` for an east side. Most shapes don't
need it. To wind round the block clicked, say, shift everything by `-face[0]`, `-face[2]`.

**What it gives back:** the builder, `{ palette, xyz, ids }` ([Blocks](#blocks)), or either of them with more:

```js
return {
  blocks: b,
  name: `Ring ${radius}`,          // its name in Layers, up to 40 characters; left out, the plugin's name
  note: "Walk round it in 50 blocks." // shown under the settings, after how many blocks it has
};
```

| In the builder | At that spot |
|---|---|
| `b.set(x, y, z, "stone")` | the block, over whatever stands there |
| `b.setIfEmpty(x, y, z, "stone")` | the block, but only where nothing else stands |
| `b.erase(x, y, z)` | nothing: a block of the build there is cleared (doorways, headroom). Needs the permission `change-blocks` |

A shape that clears anything also clears the spots its own blocks go in. What the player's own tools would leave alone stays:
locked objects, levels cut away, blocks outside a selection.

**When it can't be made:** `throw new Error("The steps need a radius of 3 or more.")`. The text is shown by the settings, and
what stands stays as it was.

**Speed:** `make` runs on a thread of its own. While a slider is dragged it's asked again as soon as it has answered, always
with the newest values, so a slow one skips steps rather than falling behind. Under 50 ms feels live. One that hasn't
answered after 15 seconds is given up on.

A shape needs no permission to be placed. It may also use `info`, `notify`, and `build.read` or `selection.read` with their
permissions; it has no panel, clicks or marks of its own. A plugin that needs those is a tool.

[Spiral stairs](../examples/spiral-stairs/main.js) is a bigger one: up or down, round a pillar, clearing its way.

## Brushes

A brush is its settings and one function from settings to the blocks round one spot. With `"kind": "brush"` in `plugin.json`,
it's in the bar of Build, Paint and Sculpt, beside the round one, and **the tool stays the tool**: Blockbrush does the stroke, the
preview, live symmetry, locked objects, the block selection and one undo step a stroke, as with its own brush.

```js
blockbrush.brush({
  fields: [
    { id: "flowers", kind: "blocks", label: "Flowers", value: ["poppy", "dandelion"] },
    { id: "apart", kind: "slider", label: "Apart", min: 1, max: 10, value: 3 }
  ],
  make({ flowers, apart }, { size }) {
    const one = name => blockbrush.blocks().set(0, 0, 0, name);
    return { variants: flowers.map(one), spacing: apart };
  }
});
```

### `blockbrush.brush({ fields, make })`

Call it once, straight away.

- `fields`: its settings, as in [Panels](#panels), all kinds but `list`, `copy` and `file`. Sliders are always live.
- `make(values, { size, tool })`: called with every field's value by its `id`. `size` is the bar's Brush size, 1 to 10 (the round
  brush reaches `size - 1` blocks from its middle), and `tool` is `"build"`, `"paint"` or `"sculpt"`. It may be `async`.

**It's asked ahead, never during a stroke.** Blockbrush calls `make` when a setting, the size or the tool changes, keeps the answer
and makes every dab from it. A stroke started before the answer is there uses the last one. So `make` can't know where the brush
is, and chance goes into `variants`.

**Where it goes:** `0, 0, 0` is the empty spot a click would fill in Build, and the block pointed at in Paint and Sculpt. The blocks
lie the same way round whichever side is pointed at.

**What it gives back:** the builder, `{ palette, xyz, ids }` ([Blocks](#blocks)), or more:

```js
return {
  blocks: b,                // or variants: [b1, b2, …], 1 to 16 that take turns, dab after dab
  spacing: 3,               // how many blocks the pointer moves before the next dab, 1 to 32; left out, 1
  note: "Best on grass."    // shown under the settings
};
```

| Tool | What it does with them |
|---|---|
| Build | puts each block in its spot where nothing stands. One that needs something to hold on to, a flower or a torch, is left out where it has nothing |
| Paint | turns the blocks standing in those spots, on the side you see, into yours. In Paint's Weather and Clone it only says where |
| Sculpt | uses only the spots: Grow, Shrink, Smooth and Flatten work there. Grow fills empty spots, so give it some above and beside the middle: a flat brush adds nothing. Grab has a ball of its own |

The block name `"held"` is the block or mix picked in the tool, so a brush can be only a shape: `b.set(x, y, z, "held")`. Air is nothing
of the brush's: it never clears.

A brush holds up to 8,000 blocks a variant, within 16 of its middle. When it can't be made, `throw new Error("…")`: the text is
shown by the settings. One that hasn't answered after 15 seconds is given up on.

By default it's for all three tools. `"tools": ["build", "paint"]` in `plugin.json` keeps it to those.

A brush needs no permission: the strokes are the player's. Besides `brush` it has only `info` and `notify`.

[Scatter](../examples/scatter/main.js) is a whole one.

## Motions

A motion is a new way for things to move in Video mode, beside Move, Spin and the others. It's the same bargain as a shape: its
settings and one function, here from settings to movement. With `"kind": "motion"` in `plugin.json`, Blockbrush does:

- its place wherever motions are added: the Inspector's list, the right-click menu in the picture, ⌘K, the plugin's tile;
- one bar on the timeline, dragged, trimmed, cut, copied, given to another object and undone like any other;
- its settings in the Inspector while the bar is picked, now or a week later;
- playing it: with other motions, attached objects, lamps, frozen and slowed stretches, in the view and in the video.

Your function is asked when the bar is made and when something about it changes, never while it plays. What it gave back is
kept in the build, so a video plays the same for someone without your plugin; they only can't change its settings.

```js
blockbrush.motion({
  seconds: 3,
  fields: [{ id: "high", kind: "slider", label: "How high", min: 1, max: 40, value: 6 }],
  make: ({ high }, { seconds }) => ({
    whole: t => ({ move: [0, high * Math.sin(Math.PI * t / seconds), 0] })
  })
});
```

### `blockbrush.motion({ id, fields, seconds, about, make })`

- **`id`** only when the plugin holds [several](#several-in-one-plugin).
- **`fields`** are the settings, as in a [panel](#panels) (no `list`, `copy` or `file`).
- **`seconds`** is how long a new bar is: 0.1 to 600, 3 unless said.
- **`about`** is what it turns and grows about: its `"middle"` unless said, or its `"feet"`, so that something squashed stays on
  the ground. The player can set another point with the red dot in the view.
- **`make(values, { seconds, object, point })`** gives back `{ whole, block, note }`, or a promise of it.
  - `seconds` is how long the bar is now. The player pulls it longer or shorter and you're asked again.
  - `object` is `{ name, size: [x, y, z], count, noBlocks }`: its size and how many blocks it has. `noBlocks` says why its blocks can't
    move one by one (a player or mob, a playing video, a whole layer, too many blocks), or is `""`. With a layer picked you're asked once
    for the whole layer, `name` being the layer's; if you only give `block`, once more for each object in it.
  - `point` is the point the player set, counted from the object's middle, or `null`.

**What it gives back:** `whole`, `block`, or both.

- `whole` is the movement of the object as one: a track.
- `block(b)` is asked once for each block and gives that block's track; nothing given back means it stays. `b` is
  `{ i, x, y, z, size, name }`, with `x, y, z` counted from the object's lowest corner (`y` 0 is its bottom row). They come from the bottom row up.
- `note` is a line shown by the settings.

**A track** is one of two things. Every time is in seconds from the start of the bar.

- A function of time: `t => ({ move, turn, size, show })`. It's looked at 30 times a second (20 for a block).
- A list of moments: `[{ at: 0 }, { at: 1, move: [0, -5, 0], pace: "in" }]`, with a `pace` for how it gets to a moment from the one before:
  `"steady"` (unless said), `"in"` (faster and faster, as a fall), `"out"` (slower and slower), `"smooth"`, or `"hold"` (it waits, then jumps).
  For many blocks this is smaller and sharper than a function.

What a moment holds, each left out when it's as at rest:

| | | |
|---|---|---|
| `move` | `[x, y, z]` | blocks from where it stands: east, up, south |
| `turn` | `[x, y, z]` | degrees round each axis. `y` is applied last, so a block with quarter turns in `x` and `z` lies flat however `y` turns it |
| `size` | a number, or `[x, y, z]` | 1 is its own size |
| `show` | 0 to 1 | how visible. A block is there or not: under 0.5 it's gone |

It's all counted from rest, not from the moment before. After the last moment it stays as it ended.

**With other motions:** movement of the whole object adds up with the object's other motions. Block by block, the bar that started last is
the one that counts, so a tower can crumble and be put together again later.

**Big objects:** over 20,000 blocks they come in cubes of 2, 3 or more blocks: `b.size` is how big, and `x, y, z` its low corner. Up to 200,000 blocks; over
that, `noBlocks` says so and only `whole` works.

**When it can't be made:** `throw new Error("Set a point beside the object first.")`. The text is shown by the settings, and the bar stays as it was.

**Speed:** as for shapes: while a slider is dragged only the newest values are asked for, and after 15 seconds it's given up on.

A motion needs no permission. It's told about the object it's given to and nothing else, and of the calls it may use only `info` and `notify`.

### Several in one plugin

A plugin can hold up to 20 motions, so there's one thing to get. List them in `plugin.json`, and hand each over under its id:

```json
"kind": "motion",
"motions": [{ "id": "hop", "name": "Hop" }, { "id": "sway", "name": "Sway" }]
```

```js
blockbrush.motion({ id: "hop", fields: [ … ], make: … });
blockbrush.motion({ id: "sway", fields: [ … ], make: … });
```

Each is a motion of its own in Video mode, by its own name and with its own settings. Only the Plugins window shows them as one, and a click
on the plugin's tile asks which. All that are listed must be handed over as the script starts. Keep an id once it's out: bars in
people's builds go by it.

The [Motion pack](../examples/motion-pack/main.js) is one: Bounce, Shake and Orbit move the whole object, Crumble each block.

## Tools

Without `kind`, a plugin is a tool: it shows a [panel](#panels), and makes [calls](#calls) to read the selection, take clicks,
change blocks or mark spots.

```js
// main.js, with "permissions": ["read-selection"] in plugin.json
(async () => {
  await blockbrush.panel.show({
    title: "Counter",
    fields: [{ id: "said", kind: "note", text: "Select some blocks, then press Count." }],
    buttons: [{ id: "count", label: "Count", primary: true }]
  });
  blockbrush.on("panel.pressed", async () => {
    const sel = await blockbrush.selection.read();
    blockbrush.panel.update({ fields: [{ id: "said", text: `${sel.count} blocks selected` }] });
  });
})();
```

A tool that lists `edit-timeline` is used in Photo and Video mode, its panel under the Scene panel, and isn't among the tools in
the editor, unless it also lists `add-object`, `change-blocks` or `read-clicks`: then it's in both. All others are in the editor
only. In Photo and Video mode the calls that change blocks, and `pick.start`, fail with `busy`. A tool that's running goes on in
the other place too, with its panel away.

## How a plugin runs

A plugin is two files, on your computer or at an https address: `plugin.json` (what it is and what it asks for) and one script.

1. The player opens Plugins and presses Get on one from the shelf (the reviewed ones, this repo's `index.json`), which
   says what each may do. Or they paste the address of any `plugin.json`, or pick a plugin's two files on their computer; Blockbrush then shows what it asks for and
   loads it only if the player says yes. Either way it keeps a copy, so the plugin works offline. A newer version
   comes once it's reviewed and listed here; for one loaded by its address, once the player checks for an update.
2. When the player uses it (a shape also when one it made is selected, a motion when its bar is picked), Blockbrush starts the script in a **Worker inside a sandboxed, hidden frame**:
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
   switches to another build. At most three tools, three shapes, three brushes and three motions run at once; one more
   stops the one started first of its kind.

A plugin's script is a classic script, not a module: there's no `import` and no top-level `await`, so async code
goes in a function as above.

## The manifest (`plugin.json`)

```json
{
  "id": "spiral-stairs",
  "name": "Spiral stairs",
  "version": "2.0.0",
  "author": "Kuues",
  "description": "A spiral staircase for the Shape tool, up or down.",
  "api": 1,
  "kind": "shape",
  "permissions": ["change-blocks"],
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
| `kind` | optional: `"shape"` for a [shape](#shapes), `"brush"` for a [brush](#brushes), `"motion"` for a [motion](#motions). Left out, it's a [tool](#tools). |
| `tools` | optional, for a brush: which of `build`, `paint` and `sculpt` it's for. Left out, all three. |
| `motions` | optional, for a motion plugin with [several](#several-in-one-plugin): 1 to 20 of `{ "id", "name" }`, ids like the plugin's, names of 1–40 characters. |
| `main` | optional, `main.js` if left out: the script's file name, in the same folder as `plugin.json` (no `/`, no `..`), ending `.js`. |
| `permissions` | optional: a list of [permissions](#permissions), each at most once. |
| `icon` | optional, its icon on its tab and panel: a list of up to 12 SVG paths (what goes in `d="…"`, starting with `M`), 1,500 characters in all, on a 24 × 24 grid. Blockbrush draws them as lines 2 wide in the text's own colour, never filled. [Tabler Icons](https://tabler.io/icons) (outline) fit as they are. Without one it's a puzzle piece. |
| `tags` | optional, what it's for: up to 3 of `building`, `terrain`, `decoration`, `farms`, `redstone`, `materials`, `video`. |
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
| `read-objects` | see the objects in the build: their names, layers and where they stand ([`objects.list`](#objectslist)) | when loading it |
| `add-object` | add blocks to the build as a new object ([`objects.add`](#objectsadd)). A shape doesn't need it | when loading it |
| `change-blocks` | erase and change blocks in the build ([`build.change`](#buildchange), and air in a shape or in `objects.add`) | when loading it |
| `edit-timeline` | read Video mode's timeline and the objects in it, and add motions and camera keys ([`timeline.read`](#timelineread), [`timeline.change`](#timelinechange)) | when loading it |

- Loading a plugin is the player's yes to everything it lists. Nothing more is asked when it first reads, adds or
  changes blocks.
- A new version that lists nothing more is taken without a question and keeps the answers as they were. One that wants
  more shows the load prompt again; yes allows the new permissions, and a "Don't allow" given before stays.
- "Ask me again" in the plugin's menu clears its answers. Then `read-build`, `read-objects`, `add-object`,
  `change-blocks` and `edit-timeline` are each asked about (Allow / Don't allow) the first time they're used, and that answer is kept.
- So a call can still fail with `denied`: handle it.
- "Don't allow" makes the call fail with `denied`. The plugin can carry on; asking again in the same run fails at once
  with `denied`, without bothering the player. Esc on the question is "not now": `denied` for this run, asked again in
  the next.
- Panels and messages need no permission.
- A file the player picks in a panel's [`file` field](#panels) needs none either: picking it is the yes, to that file only.
- [`download`](#download) is asked about every time, so there's no permission for it.
- A plugin never sees the player's other builds, the build's name, settings or texture pack, nor any file they didn't pick for it.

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

**Notes**, plugin to Blockbrush, with no `id` and no answer: `ready`, `pong`, `log` (below), `close`, `shape.made` and `motion.made`.

**Events**, Blockbrush to plugin, with no answer:

```js
{ bb: 1, event: "panel.pressed", data: { id: "build", values: { … } } }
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
       mcVersion: "26.4",                 // the Java version picked in the Download menu, newest of its run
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

**Shapes:** `blockbrush.shape` sends the call `shape.define` with `{ fields }`. Blockbrush asks for blocks with the event
`{ event: "shape.make", data: { n, values, face } }`, one at a time, and the client answers with the note
`{ call: "shape.made", args: { n, blocks, name, note } }`, or `{ n, error }` when `make` threw.

**Brushes:** `blockbrush.brush` sends the call `brush.define` with `{ fields }`. Blockbrush asks with the event
`{ event: "brush.make", data: { n, values, size, tool } }`, one at a time, and the client answers with the note
`{ call: "brush.made", args: { n, variants, spacing, note } }`, `variants` being a list of `{ palette, xyz, ids }`, or `{ n, error }`.

**Motions:** `blockbrush.motion` sends the call `motion.define` with `{ id, fields, seconds, about }`, once for each motion. Blockbrush asks with the event
`{ event: "motion.make", data: { n, motion, values, seconds, point, object, blocks, limits } }`, one at a time, `motion` being its id (`""` when it has none) and `blocks`
`{ palette, kinds: Uint16Array, xyz: Int32Array, size }` or `null`. The client answers with the note
`{ call: "motion.made", args: { n, whole: Float32Array, blocks: { counts: Uint16Array, keys: Float32Array } | null, note } }`, or `{ n, error }`. A
moment is twelve numbers: `at`, `move` × 3, `turn` × 3, `size` × 3, `show`, and the `pace` it's reached with (0 to 4, in the order above). `keys` has the blocks' moments one block after
another, `counts` how many each has.

**Errors in the plugin:** the client sends uncaught errors as the note `{ call: "log", args: { level: "error", text } }`.
Blockbrush shows the first one to the player ("<name> hit an error: …") and the rest only with `?debug`.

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
- Going in, an entry of the palette may also be `{ name: "stone", ifEmpty: true }`: that block only goes where nothing stands.
- **Air** (`air`, `cave_air`, `void_air`) going in clears the spot: a block of the build standing there goes.
- `xyz` and `ids` may be plain arrays going in; coming out they're always `Int32Array` and `Uint16Array`.
- Blockbrush's own extras aren't part of v1: writing on signs, banner patterns and cushions are left out when reading
  and can't be added.

The client has two helpers for this shape (see [client.js](client.js)):

```js
const b = blockbrush.blocks();           // a builder
b.set(0, 0, 0, "stone");                 // a later call for the same spot replaces the earlier
b.setIfEmpty(0, 1, 0, "torch");          // only where nothing stands
b.erase(1, 0, 0);                        // air: the block standing there goes
b.set(0, 0, 0, null);                    // out of the builder again: that spot is left alone
b.count;                                 // blocks so far
const blocks = b.done();                 // { palette, xyz, ids } (a shape may hand over b itself)

blockbrush.eachBlock(blocks, (x, y, z, name) => { … });
```

## Calls

Each is shown as the client call, then the raw `call` name. Every call returns a promise that rejects with a
`BlockbrushError` (`err.code`, `err.message`) on failure.

### `info`

`blockbrush.info()` → `call: "info"`, no args. Needs no permission.

```js
{ api: 1, granted: ["read-selection"], mcVersion: "26.4", limits: { … } }
```

`granted` drops a permission once the player has said "Don't allow" to it.

### `selection.read`

`blockbrush.selection.read()` → `call: "selection.read"`. Needs `read-selection`. `allStates: true` and `contents: true` work as in `build.read`.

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
corners included. A box that stays within `clickReach` (64) blocks of a block the player clicked in this run needs only
`read-clicks`, and asks nothing. Any other box needs `read-build`.

`allLevels: true`, beside `box` or alone, also gives the blocks the levels slider hides: a farm cut open to look into still has
its roof. Hidden objects and layers stay left out.

`allStates: true` gives every property a block has. Without it, names leave out the ones that don't change how a block looks, such as a
note block's `note`.

`contents: true` also gives what containers hold, beside `blocks`. A container with nothing in it isn't listed.

```js
contents: [
  { at: [4, 1, -2], items: [[0, "minecraft:iron_ingot", 41, 0], [1, "minecraft:stick", 1, 2]] },
  { at: [6, 1, -2], items: [[0, "minecraft:written_book", 1, 1]], page: 3, pages: 15 },   // a lectern: the page it's open at, from 0
  { at: [8, 1, -2], items: [], shut: [1, 2] }                                             // a crafter's shut slots
]
```

An item is `[slot, name, count, more]`. `more` is 0 for a plain one. A name, enchantments or anything else on it give it a number, the same for
items that are alike in all of that, so two stacks go together when both name and `more` are equal. What it is isn't said, and the numbers
mean something only within one answer. Items from mods keep the names their file gave them. At most `maxContents` stacks.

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
- **An `ifEmpty` block** is added the same way, and leaves a block that's there alone.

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

### `view.look`

`blockbrush.view.look({ blocks, fresh })` → `call: "view.look"`. Needs no permission: it only changes what's drawn. Shows other blocks
in place of the build's own for a while, such as a circuit while it runs.

```js
blockbrush.view.look({ blocks: {
  palette: ["redstone_lamp[lit=true]", "air", { name: "piston_head[facing=up]", shift: [0, -0.5, 0] }, null],
  xyz: Int32Array.of(4, 1, 2,  5, 1, 2,  6, 2, 2,  7, 1, 2),   // in the build's own coordinates
  ids: Uint16Array.of(0, 1, 2, 3)
} });
```

| Argument | |
|---|---|
| `blocks` | `{ palette, xyz, ids }`: what changes since the last call, and only that. Everything shown before stays. |
| `fresh` | `true`: forget what was shown before, and start again from the build. Alone, without `blocks`: the build as it is. |

An entry of the palette is:

- **a block's name**: that block is shown there, whether the build has one there or not.
- **`"air"`**: nothing is shown there.
- **`{ name, shift: [x, y, z] }`**: the block, drawn that far from its place, each −2 to 2. A moving block is half-way at 0.5.
- **`null`**: the build's own block again.

Answers `{ count }`: how many places now show something else than the build has, at most `maxLook` (100,000). It has a limit of its own,
`looksPerSecond` (60), and doesn't count as one of `callsPerSecond`. Only the blocks sent and the ones beside them are drawn again, so send
changes and not the whole circuit.

The build stays as it is. A look is never saved, undone, downloaded, counted or in a picture, and `build.read` reads the build itself. What
else to know:

- Corners of stairs, fence joins and redstone wire are shown as named. Nothing is worked out from the neighbours.
- By Night and Daylight a light block that comes on is bright, but doesn't light what's round it.
- The levels slider cuts it like the build. It's away in Photo and Video mode and while the player drags a big object, and comes back
  after; calls in the meantime count.
- When the player changes a block, the look at that place goes and the change shows. `build.changed` says that something changed.
- With `pick.start`, a click lands on what's shown, and `pick.clicked` names the block shown.
- It goes when the plugin stops or another build opens.

It fails with `taken` while another plugin is showing something, with `bad-block` and with `too-big`. Then nothing has changed.

### `pick.start`

`blockbrush.pick.start({ radius, ground, hint })` → `call: "pick.start"`. Needs `read-clicks`, and a panel on screen (the
player turns clicks on and off with a button there). Answers `{ on }`.

| Argument | |
|---|---|
| `radius` | 0 to 32: the size of the rings drawn round the block under the pointer, to show how far a click reaches. 0 (the default): only the block's outline. |
| `ground` | `true`: a click on empty ground counts too. |
| `hint` | up to 80 characters, shown over the view: "<plugin name>: <hint>. Esc stops." |

From then on a click on the build sends the event `pick.clicked`; a drag still turns the view. Call it again to change
the radius or the hint. It ends with `pick.stop()`, or when the player presses Esc, takes another tool or opens Photo
mode or Walk inside (the event `pick.ended` says which). Once the player has ended it, only the player can turn it on
again: `pick.start` then keeps the new settings and answers `{ on: false }`.

### `pick.stop`

`blockbrush.pick.stop()` → `call: "pick.stop"`, no args. Needs `read-clicks`.

### `objects.add`

`blockbrush.objects.add({ name, blocks, at })` → `call: "objects.add"`. Needs `add-object`; can fail with `denied`.

| Argument | |
|---|---|
| `name` | the object's name in Layers, 1–40 characters of plain text. |
| `blocks` | `{ palette, xyz, ids }`, positions relative to the new object; when a spot is given twice, the later one wins. |
| `at` | `[x, y, z]`: where the object's `0, 0, 0` goes, in the build's coordinates (e.g. a corner from `selection.read`'s `bounds`). Left out: next to the build, where the player is looking, as Paste puts things. |

```js
{ uid: 41, count: 296, at: [18, 0, -3],    // the new object, how many blocks it holds, where its 0,0,0 landed
  erased: 0, skipped: 0 }                  // blocks cleared for it, and left alone
```

- **Air** in it clears those spots, and then the object's own spots too, so it stands free of what was there. That needs `at`
  and `change-blocks` as well, and may clear at most `maxChange` blocks. What `build.change` leaves alone stays (`skipped`).
- The new object is **one undo step**, with what it cleared, named "<plugin name>: <name>" in History, and is selected afterwards.
- Every name must be a block the game has (`bad-block`, with the name, when one isn't). Properties a block doesn't
  have are dropped, as the game drops them.
- It fails with `busy` while the player is in the middle of something (dragging, a stroke, Walk inside, Photo or Video mode),
  with `too-big` when the build would go over its block limit, and with `no-room` when all of it was `ifEmpty` and
  something stood everywhere.
- It can be changed again with [`objects.change`](#objectschange) as long as the plugin runs. For something with settings that
  should stay changeable after that, make it a [shape](#shapes).

### `objects.change`

`blockbrush.objects.change({ uid, blocks, name })` → `call: "objects.change"`. Needs `add-object`; can fail with `denied`.

Gives an object this plugin added other blocks, another name, or both, where it stands now: for a live preview while the
player drags a slider, say.

| Argument | |
|---|---|
| `uid` | the number `objects.add` answered in this run. Any other is `bad-args`. |
| `blocks` | optional: all of its blocks, as for `objects.add`, round the same `0, 0, 0`. Air and `ifEmpty` work the same, and what it cleared before comes back where it isn't cleared again. |
| `name` | optional: its new name. One the player gave it stays. |

It answers what `objects.add` does, `at` being where its `0, 0, 0` is now: the player may have moved it. What they have selected stays
selected.

- All the changes to an object during one press of the mouse are **one undo step**, so a `live` slider's drag is one, however
  many times you change it. Wait for the answer before you send the next, and skip the steps in between when you fall behind.
- It fails with `changed` when the object isn't the plugin's to change any more: deleted, painted, reshaped, turned, stretched
  or locked by the player. `message` says which. Undoing that makes it changeable again. Add a new one, or stop.

### `objects.list`

`blockbrush.objects.list()` → `call: "objects.list"`, no args. Needs `read-objects`; can fail with `denied`.

```js
{ objects: [
  { uid: 41, name: "Tower", layer: "Layer 1", hidden: false, locked: false, mine: true,
    bounds: { min: [18, 0, -3], max: [24, 30, 3] } },
  …
] }
```

The build's objects in the order they were made. `uid` is the number `objects.add` answers and the timeline calls take; it stays the same
as long as the build is open. `bounds` are its drawn blocks, `null` for one that isn't on show (`hidden`). `mine`: this plugin added it in this
run. Objects that cut have no blocks of their own and aren't in it. For the blocks in one, read its box with `build.read`.

### `blocks.list`

`blockbrush.blocks.list()` → `call: "blocks.list"`, no args. Needs no permission.

```js
{ blocks: [
  { name: "minecraft:oak_planks", label: "Oak Planks", color: "#a2834f", group: "Wood", cube: true, clear: false, light: 0,
    stairs: "minecraft:oak_stairs", slab: "minecraft:oak_slab", fence: "minecraft:oak_fence", gate: "minecraft:oak_fence_gate" },
  …
] }
```

Every block a plugin can name, over 1,200 of them, and what Blockbrush knows of each. It's the same for everyone, so ask once.

| | |
|---|---|
| `label` | its name as Blockbrush writes it |
| `color` | its average colour, roughly: Blockbrush's own, whatever textures the player has loaded |
| `group` | its kind, as in the block picker: `Stone & building`, `Wood`, `Nature`, `Plants`, `Colorful`, `Decoration`, `Ores & metals`, `Nether & End` or `Other` |
| `cube` | it fills its whole space |
| `clear` | you see through it: glass, leaves, ice, water, bars |
| `light` | the light it gives as it's placed, 0 to 15. One that has to be lit first is 0 |
| `stairs`, `slab`, `wall`, `fence`, `gate`, `pane` | the shapes it also comes as, by name; only those it has |

### `timeline.read`

`blockbrush.timeline.read()` → `call: "timeline.read"`, no args. Needs `edit-timeline`; can fail with `denied`.

The timeline of Video mode, the objects it can move, and the camera. Everything is in the build's own coordinates and in
seconds.

| Result | |
|---|---|
| `open` | whether Video mode is on. Reading works without; `timeline.change` doesn't. |
| `length`, `time`, `ease` | how long the timeline is, where its playhead stands, and the pace keys without one of their own go at. |
| `frame` | `{ aspect, fov }`: the picture's width over its height, and the degrees it shows from top to bottom with the lens as it is. |
| `camera` | `{ eye, look, lens, roll }` as the player sees it now: where it stands, the spot it looks at, the lens in degrees (15–100) and its roll (±30). |
| `objects` | `[{ uid, name, box, hidden, attachedTo, actor? }]`: the build's objects and the timeline's actors. `box` is `[[x, y, z], [x, y, z]]`, its first and last block, `null` while none of it shows. One that's `attachedTo` another moves with it. |
| `picked` | what's picked in the Scene panel: `{ name, uids }`, an object and its one `uid`, or a layer and all of its objects'. `null` when nothing is. |
| `keys` | `[{ id, time, camera, ease, hold, mine }]`, in order. |
| `motions` | `[{ id, object, kind, start, end, mine, … }]`: as `timeline.change` takes them, with `kind: "other"` and nothing more for the kinds it doesn't. One that moves a whole layer has `object: null` and `layer`, the layer's name; `timeline.change` can't add those. |

`mine` is `true` for what this plugin added since it was started, as long as the player hasn't changed it.

### `timeline.change`

`blockbrush.timeline.change({ motions, keys, remove, say })` → `call: "timeline.change"`. Needs `edit-timeline`; can fail
with `denied`.

```js
const now = await blockbrush.timeline.read(), tower = now.objects.find(o => o.name === "Tower");
await blockbrush.timeline.change({
  motions: [{ object: tower.uid, kind: "scale", from: 0, to: 100, start: 0, end: 2, ease: "out" }],
  say: "Grow the tower"
});
```

What it adds are ordinary motions and camera keys: the player changes, undoes and saves them like their own, and the video
plays without the plugin.

| Argument | |
|---|---|
| `motions` | a list of motions, below. |
| `keys` | `[{ time, camera: { eye, look, lens?, roll? }, ease?, hold? }]`: the camera at that moment, to a tenth of a second. Between keys it moves by itself. `hold`: seconds it stands still first. Light, weather and the rest stay as the timeline has them there. |
| `remove` | ids of motions and keys to take away. Only what's `mine` goes; other ids are passed over. |
| `say` | up to 60 characters: what the step is called. |

Every motion has `object` (a `uid`), `start` and `end` (0 to `maxLength`, at least 0.1 apart), `kind`, and may have `ease`
(`"steady"`, `"smooth"`, `"in"` or `"out"`; a key's may also be `"cut"`: it holds, then jumps to the next). Before its start
an object stands as the motion begins, after its end as it ends. Moves add up.

| `kind` | |
|---|---|
| `move` | `direction` (`"north"`, `"east"`, `"south"`, `"west"`, `"up"`, `"down"`) and `blocks`: how far in all, at 0.05 to 100 blocks a second. |
| `path` | `points`: 1 to 64 `[x, y, z]` its middle goes through, from where it stands. `face: true` turns it the way it goes. |
| `spin` | `degrees` in all, round `axis` (`"x"`, `"y"`, the default, or `"z"`). |
| `swing` | `degrees` (±360) round `axis`; `back: true` swings it back again. |
| `scale` | `from` and `to` in percent (0–1,000), growing up from its feet. |
| `fade` | `from` and `to` in percent (0: not there, 100: solid). |

`spin`, `swing` and `scale` take a `pivot`, `[x, y, z]`: what they turn or grow about.

Answers `{ keys, motions, removed, length }`: the ids of what was added, in the order given, the ids taken away, and how
long the timeline is now (it grows to fit). The whole call is **one undo step** of the timeline, "<plugin name>: <say>", and all
of it is done or none. It fails with `busy` outside Video mode, and while the player records, makes the video or drags
something; with `taken` where a key stands already, or on a lane the player locked; with `too-big` past `maxKeys` or `maxMotions`.

### `download`

`blockbrush.download({ name, data })` → `call: "download"`. Needs no permission: the player is asked each time, with the file's name and size.

| Argument | |
|---|---|
| `name` | its file name, up to 100 characters, with one of these endings: `txt md csv tsv json yaml yml toml snbt mcfunction mcmeta nbt dat schem schematic litematic mcstructure blockbrush png jpg jpeg gif webp obj mtl stl ply glb gltf vox mid midi wav mp3 ogg zip`. Slashes and the like become dashes. |
| `data` | text (saved as UTF-8), an `ArrayBuffer` or a typed array, up to `maxFile`. |

Answers `{ name, size }` once it's saved, `name` being what it was called. "Don't save" fails with `denied`; after three of those in a row it isn't
asked again in that run. Call it when the player asks for the file, from a button.

### `store.get`, `store.set`

`blockbrush.store.get()` → `call: "store.get"`, no args: what the plugin kept last, or `null`. Needs no permission.
`blockbrush.store.set(data)` → `call: "store.set"`, `args: { data }`. `null` forgets it.

A place for a tool's own data, there again the next time it runs: presets, a list the player made. `data` is plain JSON (text,
numbers, `true`, `false`, `null`, lists, objects), up to `maxStore` characters as JSON text (`too-big`), and replaces all of what
was there; anything else in it is `bad-args`.

```js
const mine = await blockbrush.store.get() || { presets: [] };
mine.presets.push({ name: "Big", size: 20 });
await blockbrush.store.set(mine);
```

It's kept in the player's browser with their copy of the plugin: a newer version still has it, removing the plugin deletes
it, and it's never in a build, a project file or a backup. A plugin with the same `id` loaded from another place has its own.
For a panel's settings there's less to do: [`remember`](#panels). (`get` in the client gives `data` itself; the raw answer is
`{ data }`.)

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

With `remember: true` beside `title`, the values come back by themselves the next time the plugin runs: each field that was
changed, by the player or by you, starts at what it was last, and `values` in the answer has them. They go by the field's `id`
and `kind`; one that no longer fits (an option that's gone) starts at its `value`. `file` fields and picked rows aren't kept.

**Fields** (at most 40). Every field has an `id` (1–40 characters, unique in the panel) and `kind`. `label` is plain
text up to 40 characters. `hidden: true` leaves it out of the panel; it keeps its value.

| `kind` | Settings | Value |
|---|---|---|
| `number` | `min`, `max`, `step` (default 1) | a number, kept within min…max and on the step |
| `slider` | `min`, `max`, `step` (default 1), `live` (`true`: `panel.changed` comes while it's dragged too, not only when let go) | the same |
| `toggle` | `fold` (`true`: an arrow that opens and closes instead of a tick box, for fields you show and hide under it) | `true` / `false` |
| `button` | | none: a button among the fields. It sends `panel.pressed` like the ones at the foot. |
| `choice` | `options`: 2–100 `{ value, label, group }`, value a string up to 40; `group` (optional) puts neighbouring options with the same one under that heading | one of the values |
| `text` | `maxLength` (up to 200, default 40), `placeholder` | a string |
| `block` | `only`: `"any"` (default), `"full"`, `"stairs"`, `"slab"` | a block name, chosen with Blockbrush's block picker. With `optional: true` a tick box beside it switches it off: then the value is `""`, and ticked again it's the block it was. `off: true` starts it switched off, `value` being the block it gets once ticked |
| `blocks` | `only` as for `block`, `max` (1–12, default 8) | a list of block names, at least one: a mix, which the player adds to and takes from |
| `note` | `text` (up to 200) | none: text to read, for tips or a result. Empty text takes no room. |
| `copy` | `text` (up to 1,000) | none: text in a box with a Copy button, for a command or a list to paste elsewhere |
| `list` | `rows`: up to 500 `{ block?, text, value?, id? }`, `pick` (`true`: the player can pick one of the rows that have an `id`, text up to 256) | none: rows to read, a swatch when `block` is a block name. With `pick`: the picked row's `id`, `""` when none is. With `remove: true` too, Delete or Backspace with a row picked sends `panel.removed` |
| `file` | `accept`: up to 20 endings like `".png"` (any file when left out) | none: a button to pick a file with. Its bytes come once, with `panel.file` |

In a list row, `text` is up to 80 characters and `value` a number or up to 40 characters. Text that's too long is cut,
here and in every other place that shows text.

**Buttons**: up to 4 `{ id, label, primary? }`, along the panel's foot. The panel's Stop button is Blockbrush's own.

`blockbrush.panel.update({ title?, values?, fields?, buttons? })` → `call: "panel.update"`. `values` sets fields' values by id;
each entry of `fields` changes the field with the same id, and only has to say what changes: `{ id: "said", text: "Done" }`,
new `rows` for a list, `hidden: true`. (With another `kind` it's a new field in that place.) `buttons` replaces all the buttons.
Answers `{ values }`.

**A file from the player**: with a `file` field in the panel, the player picks a file on their computer and only that one is
handed over, at that moment. Files over `maxFile` or with another ending are turned away with a message, so they never reach you.

```js
blockbrush.on("panel.file", async ({ id, name, bytes }) => {   // bytes: a Uint8Array, yours to keep
  const picture = await createImageBitmap(new Blob([bytes]));
  …
});
```

What's in it is whatever someone made it: check it before you trust it.

`blockbrush.panel.close()` → `call: "panel.close"`. The plugin keeps running without a panel.

The player closing the panel stops the plugin (after the `stopping` event).

## Events

Listen with `blockbrush.on(name, fn)`; `blockbrush.off(name, fn)` stops listening.

| Event | `data` | When |
|---|---|---|
| `panel.changed` | `{ id, value, values }` | a field changed. Sliders and number fields send when let go or typed, not on every step (but see `live`). |
| `panel.pressed` | `{ id, values }` | a button was pressed. |
| `panel.removed` | `{ id, value, values }` | Delete or Backspace with a row picked in a `list` that has `remove`: `value` is the row's `id`. |
| `panel.file` | `{ id, name, size, bytes, values }` | the player picked a file in a `file` field: its name, up to 100 characters, how many bytes, and the bytes as a `Uint8Array`. Picking again, the same one too, sends it again. |
| `pick.clicked` | `{ at, face, block }` | the player clicked a block (after `pick.start`): where it is as `[x, y, z]`, the side clicked as `[x, y, z]` pointing out of it (`[0, 1, 0]` is its top) and its name. With `ground`, a click on empty ground gives the spot a block would go, `face` `[0, 1, 0]` and `block` `null`. |
| `pick.ended` | `{ why }` | clicks don't come any more: `"player"` (Esc or the panel's button), `"tool"` (another tool, Walk inside, Photo mode, another plugin) or `"stop"` (`pick.stop`). |
| `build.changed` | `{}` | the build changed: by the player, by undo or by a plugin (at most every 500 ms, and never in the middle of a drag). Only with `read-build`, `read-clicks` or `read-objects`; read it again for what's there now. |
| `selection.changed` | `{ count }` | the selection changed (at most every 500 ms). Only with `read-selection`; read it again for the blocks. |
| `timeline.changed` | `{}` | the timeline or the build changed, or Video mode was opened or left (at most every 500 ms). Only with `edit-timeline`; read it again for what it is now. |
| `stopping` | `{ why }` | the plugin is about to be stopped: `"closed"` (panel closed), `"stop"` (Stop pressed), `"build"` (another build opened), `"room"` (another plugin was started, and it was the oldest of three). The Worker ends 1 second later; calls made meanwhile fail with `stopped`. |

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
| `no-room` | none of the blocks could go anywhere: all were `ifEmpty`, and something stood in every spot. |
| `taken` | another plugin has it: a key stands at that time already, the lane is locked, or the view shows another plugin's blocks. |
| `busy` | the player is in the middle of something, or a question to the player is already open. Try again later. |
| `changed` | the object isn't as the plugin left it, so `objects.change` leaves it alone. |
| `stopped` | the plugin is being stopped. |

## Limits

`hello` and `info()` carry the numbers below as `limits`, so a plugin can read them rather than copy them.

| `limits` key | v1 | |
|---|---|---|
| `maxBlocks` | 1,000,000 | blocks in one read, shape or `objects.add`; a build holds at most this many in all |
| `maxChange` | 100,000 | blocks in one `build.change`, and cleared by one shape or `objects.add` |
| `clickReach` | 64 | how far from a clicked block `read-clicks` lets a plugin read |
| `maxPalette` | 4,096 | different block names in one `{ palette }` |
| `maxNameLength` | 256 | characters in one block name |
| `maxCoord` | 4,096 | relative positions in a shape and in `objects.add` stay within ±this on each axis |
| `maxMessageBytes` | 32 MB | one message, counting typed arrays and strings |
| `callsPerSecond` | 20 | on average, with bursts up to `burst` |
| `burst` | 40 | |
| `notifySeconds` | 2 | at most one `notify` this often; extra ones fail with `rate-limited` |
| `maxFields` | 40 | fields in a panel |
| `maxRows` | 500 | rows in a `list` field |
| `maxOptions` | 100 | options in a `choice` field |
| `maxMarks` | 50,000 | marks in one `view.mark` |
| `maxContents` | 200,000 | stacks in the containers of one `build.read`, each container counted as one more |
| `maxLook` | 100,000 | places shown by `view.look`, in one call and in all |
| `looksPerSecond` | 60 | calls of `view.look`, on average |
| `maxKeys` | 60 | camera keys on a timeline, the player's included |
| `maxMotions` | 200 | motions on a timeline, the player's included |
| `maxLength` | 600 | seconds a timeline can be long |
| `maxText` | 200 | characters in a note, a text field or a message |
| `maxCopy` | 1,000 | characters in a `copy` field |
| `maxFile` | 16 MB | a file picked in a `file` field, and one handed over with `download` |
| `maxStore` | 65,536 | characters of JSON a plugin keeps with `store.set`, and as much again for remembered panel values |
| `maxBrush` | 8,000 | blocks in one variant of a brush |
| `brushReach` | 16 | how far a brush's blocks may lie from its middle, on each axis |
| `maxVariants` | 16 | variants of a brush |

A motion holds at most 2,000 moments for the whole object, 64 for each block and 400,000 for all of them, over at most 20,000 blocks or cubes of an object of up to
200,000 blocks. A function's samples are thinned to what's needed, so it rarely comes near.

Timeouts: `ready` within 5 s of starting; 30 s without a `pong` asks the player; the Worker ends 1 s after `stopping`.
Questions to the player have no timeout. One question is open at a time per plugin (a second fails with `busy`), and
one `objects.add`, `objects.change` or `build.change` runs at a time.

A shape, or `objects.add` with `at`, keeps the object inside the build's area: x and z within ±250,000, y within ±2,048.

## Versions

- `bb: 1` in every message is the protocol version; `api` in the manifest and in `hello` is the API version. They move
  together.
- Within version 1, Blockbrush may add calls, events, field kinds, error codes, `limits` keys and result fields. A
  plugin should ignore fields it doesn't know.
- Anything that would break a version 1 plugin makes version 2. Blockbrush keeps running version 1 plugins alongside.

### Planned, not in v1

Nothing below works yet. It's here to show that each fits beside what there is, without changing a plugin written today.

- More of the timeline: light and weather in keys, effects like fireworks.
- Writing on signs, banners, cushions.
