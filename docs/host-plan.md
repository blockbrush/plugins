# Running plugins in Blockbrush: the plan

What `index.html` needs so plugins work as [api.md](api.md) describes. Written to be handed over as the brief for that
work. Names of Blockbrush's own functions are as of Nov 2026 (check they still exist).

**Built in December 2026** (index.html, section "Plugins"). What came out differently, or was added:

- **The shelf** (`#plugins-dialog`, laid out like Browse builds): this repo's index with a Get button on each. The card
  already says what the plugin may do, so Get asks nothing more. Under it, the player's own plugins (Run, Update,
  Remove, answers to take back) and the address field, whose prompt is the one of §2.
- **The button** is a puzzle piece in the header, by ⌘K's magnifier (Kuues may move it).
- **The frame's policy** names a fresh nonce per frame, not the boot script's hash. The page's own policy still has the
  hash (`tools/csp.js`).
- **Before the first plugin of a visit** the sandbox is tried from inside (`plugProve`): if a script gets anything over
  the network, plugins stay off in that browser.
- **Kept plugins** are a record `"plugins"` in the builds store, not a store of their own (a new store would need a new
  version of the database, which another open tab can block).
- **Several plugins**: one panel, a tab for each. One Stop button, no × beside it.
- **Clicks** (`pick.start`), **a box round a click** (`build.read({ box })`), **`build.change`** and the **`copy`** field:
  new permissions `read-clicks` and `change-blocks`; api.md has the rules.
- A field the player is typing in or dragging isn't redrawn when the plugin updates it.

## The decisions this follows

- **One file stays one file.** The sandbox is made inside index.html (a `srcdoc` frame plus a Worker), so plugins
  work on the live site and from index.html opened on its own alike. No second page, no second host.
- **Plugins never put HTML on screen.** Panels are described and Blockbrush draws them.
- **Asking:** the load prompt lists every permission; `read-build` and `add-object` also ask the first time they're
  used, remembered per plugin version. No asking every time.
- **No downloads in v1.**

## 1. The sandbox

```
index.html ──MessagePort──▶ Worker (client.js + the plugin's main.js)
     │                         ▲
     └─ <iframe sandbox="allow-scripts" srcdoc="…" hidden>   made the Worker, handed it the port
```

**The frame.** One hidden `<iframe>` per running plugin, with only `sandbox="allow-scripts"` (no `allow-same-origin`,
`allow-popups`, `allow-forms`, `allow-top-navigation`, `allow-modals`). Its origin is opaque, so it shares nothing with
blockbrush.app: no IndexedDB (saved builds), no localStorage, no cookies, no BroadcastChannel with our tabs (the tab
lock protocol stays ours alone).

Its `srcdoc` is fixed text, the same for every plugin:

```html
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'sha256-<boot>' blob:; worker-src blob:; connect-src 'none'">
<script>/* boot: the exact text whose hash is above */</script>
```

The boot script waits for one message from its parent (checks `e.source === parent`) carrying `{ code }` and a
`MessagePort`, makes `new Blob([CLIENT, "\n;\n", code], { type: "text/javascript" })`, starts a classic Worker from its
blob: URL, revokes the URL, and posts the port to the Worker (`worker.postMessage(null, [port])`). It then does nothing
more: messages go host ↔ Worker straight over the port, never through the frame.

**Why the network is shut.** A `srcdoc` frame inherits the page's policy, and a blob: Worker inherits its maker's,
including the frame's `<meta>` one. Every policy applies, so the Worker gets the page's `connect-src https:` *and*
`connect-src 'none'`: nothing connects. `importScripts` of a URL fails on the meta policy's `script-src`. Workers have
no DOM (no `<img>` pings, no navigation, no frames) and no WebRTC. **Check this in Chrome, Safari and Firefox** (the
sandbox test below): if a browser lets the Worker fetch, plugins stay off in that browser until it's closed.

**Why a Worker.** A frame that loops forever can freeze the tab (sandboxed frames often share the page's process). A
Worker can't. **Check Safari** lets an opaque-origin frame start a blob: Worker; if not, run the plugin in the frame
itself there, and say Stop may take a moment.

**Stopping** a plugin removes its frame, which ends its Worker. `stopping` goes out first, the frame is removed 1 s
later, and the port is closed.

**The page's own policy** (`tools/csp.js`):
- `script-src` gets the boot script's hash. The boot text lives in index.html as a `<script type="text/plain"
  id="plugin-boot">`, which never runs in the page. The page builds the srcdoc from that block's own text, so whatever
  minifying does to it, the hash csp.js takes of the same block (after minifying, as now) matches. csp.js hashes only
  runnable scripts today: add this block.
- The meta policy inside the srcdoc carries the same hash; the page fills it in at run time from the block's text
  (`crypto.subtle.digest`).
- `frame-src`: `about:srcdoc` frames aren't fetched; check `tests/csp-test.js` doesn't see a violation. If one shows,
  add `frame-src 'self'`.
- `connect-src https:` already covers fetching plugin files and the index.
- **Privacy line** (`#privacy`): add "Plugins you load are fetched from the address you give, and can't reach the
  internet themselves."

## 2. Loading a plugin

New section `// ---------- Plugins ----------`.

**Where it's reached:** a Plugins menu (top bar, beside Show? or in the header's ⌘K area: Kuues's call), with
"Load a plugin…", the plugins loaded (Run, Update, Remove), and ⌘K entries: "Load a plugin", "Run <name>" (made fresh
each time like `toggleCmds`). Not on phones in v1 (no room for the panel), as with Photo mode.

**Load a plugin** (`#plugin-dialog`):
1. An address field. Turn GitHub `blob` pages into raw addresses as `shareAddress` does (reuse it). https only;
   `http://localhost` too with `?debug`.
2. Fetch `plugin.json` with `shareFetch`'s settings (no credentials, no referrer, no cache, 30 s) and a 16 KB cap;
   check it with the manifest rules (`scripts/check.js` has them; port the same checks). Fetch `main` from the same
   folder, 512 KB cap. Hash it (`crypto.subtle.digest("SHA-256")`).
3. Fetch the index (`https://raw.githubusercontent.com/blockbrush/plugins/main/index.json`, 1 MB cap; `?debug&plugins=`
   points elsewhere, as `builds=` does for the library) only when the dialog opens. **Reviewed** when an entry's `url`
   is exactly this address, and `id`, `version`, `api`, `permissions` match the manifest and `sha256` the script. An
   index that can't be fetched just means "not reviewed".
4. The prompt, every manifest string through `esc()` / `textContent`:
   - Reviewed: "**Spiral stairs** 1.0.0 by Kuues. Reviewed: someone read this version's code. It can: add blocks to
     your build (asks first). [Load] [Cancel]"
   - Not reviewed: "**Spiral stairs** 1.0.0 by Kuues, from raw.githubusercontent.com. Not reviewed: nobody has checked
     this plugin. It runs sealed off from your saved builds and the internet, and can only do what's listed. It can: …
     [Load anyway] [Cancel]"
   - The host is shown as people know it (`shareHost`). Permission lines in plain words: "read the blocks you select",
     "read every block in your build (asks first)", "add blocks to your build as a new object (asks first)".
5. A plugin with `api` > 1: "needs a newer Blockbrush", no Load button.

**Kept** in IndexedDB (a store `plugins`, not localStorage: scripts are up to 512 KB): `{ url, manifest, code, sha256,
reviewed, answers: { "read-build": "allow" | "deny" }, loadedAt }`. The kept code is what runs, so a plugin works
offline and never changes on its own. **Update** fetches again: same hash, "up to date"; another, the load prompt again
for the new version (answers dropped, review looked up again). **Remove** forgets it. The Plugins list shows each
one's answers with a way to take them back.

Not part of a build: plugins are the player's, across builds. A backup file doesn't carry them.

## 3. The message router

One object per running plugin: `{ id, manifest, frame, port, ready, bucket, asking, adding, badCount, lastPong }`.
At most 3 plugins running at once; the same plugin twice just brings its panel forward.

Every message from the port:
1. Must be a plain object with `bb === 1`. `call` a string in the table; `id` a whole number 1…2³¹−1 (notes have none);
   `args` a plain object. Otherwise `bad-message` (answered when `id` is usable); 10 of those stop the plugin.
2. Before `ready`, only `ready` is taken.
3. Rate: a token bucket, 20 a second, 40 at most; empty → `rate-limited`. Notes (`pong`, `log`) don't count.
4. Permission: the call's permission must be in the manifest (`not-allowed`), not refused (`denied`), and when it
   asks first, asked (one question at a time per plugin, else `busy`).
5. Size: count what came in (typed arrays' `byteLength`, strings' length × 2) and refuse over 32 MB with `too-big`.
6. Run the call; answer `{ ok: true, result }` or `{ ok: false, error: { code, message } }`. Results are fresh copies
   of plain data, never Blockbrush's own objects. Exceptions inside a handler answer `bad-args` with a short message,
   never a stack.

The table, name → `{ perm, ask, run }`:

| call | perm | ask | does |
|---|---|---|---|
| `info` | | | `{ api, granted, mcVersion, limits }` |
| `selection.read` | read-selection | | §4 |
| `build.read` | read-build | first time | §4 |
| `objects.add` | add-object | first time | §5 |
| `panel.show` / `panel.update` / `panel.close` | | | §6 |
| `notify` | | | `flashHelp` (the toast), "<plugin name>: <text>", text cut to 200; once per 2 s |
| `close` (note) | | | stop, `why: "closed"` |
| `ready`, `pong`, `log` (notes) | | | handshake; keep-alive; errors (the first shown, all logged with `?debug`) |

**Events out:** `hello` on start; `ping` every 5 s (no `pong` for 30 s: "<name> isn't responding: Stop / Wait");
`panel.change`, `panel.button`; `selection.changed` (only with read-selection), throttled to 500 ms, sent from where the
selection changes: `selection` (the selected objects) and `blockSel` (its `selV` bump); `stopping` before a stop, and
for every running plugin when the open build changes (`renderBuilds` / the build switch: `why: "build"`).

## 4. Reading blocks

From `built`, the build as drawn (`xs`, `ys`, `zs`, `keys`, `owner`; `alive` for removed slots), so paint, erasing,
stair corners and joins come out as the player sees them. Hidden objects never reach `built` (`p.hidden` is skipped
when it's made); also skip blocks the levels slider cuts away (the `computeSliced` mask).

- `selection.read`: blocks picked with Select (`selHas(i)`), `from: "blocks"`; else every block whose `owner` is a
  selected object, `from: "objects"`; else `from: "none"` and empty.
- `build.read`: every block, `from: "build"`.

Each block's key becomes a game id with `exportIdNewest(key)`, then: drop Blockbrush's own properties (`text=`,
`patterns=`, `cushion=`, `sit=`, `on=`); a cushion "block" (`<colour>_cushion`) is left out; `persistent=true` on leaves
is left out too (the API speaks of how blocks look). Build the palette as you go (a `Map` from id to its index; over
4,096 different → `too-big`). `xyz` as `Int32Array`, `ids` as `Uint16Array`, both transferred. Over `HARD_CAP` can't
happen (the build is capped).

A million-block read is a loop over `built`: keep it to one pass, and do it in a timer, not inside a drag.

## 5. Adding an object

Close to `importSchematic`'s tail:
1. Check `name` (1–40, plain text), `place`, and the blocks: `palette` strings ≤ 256 characters; `xyz` length a
   multiple of 3 and whole numbers within ±4,096; `ids` the right length and each below `palette.length`.
2. Each palette name: `safeState`, `newName`, then the base name must be in `gameBlocks()` (else `bad-block`
   "<name>"). Properties the block doesn't have are dropped, using the same list (keep `waterlogged`). Air names are
   skipped. Then `blockForState(name)` for the key.
3. Later duplicates win (a `Map` by position). Nothing left → `bad-args` "no blocks".
4. The build's count plus these over `HARD_CAP` → `too-big`.
5. `busy` when `inputBusy()`, a modal move, Walk inside, Photo mode, `tabPaused`, or a build switch (`switching`) is
   under way, or another `objects.add` of this plugin hasn't finished.
6. `newPart({ shape: "custom", keepBlocks: true, voxels, vkeys, voxelsId: ++voxelsIdCounter, name, mode: "add",
   texture: … })`. `place: "beside"`: centre as import does (x, z round the middle, y from the lowest) and
   `spawnInView`. `{ at }`: `ox, oy, oz` so the plugin's 0,0,0 lands at `at`, within the build's position limits
   (`OFF_XZ`, y ±2048).
7. One undo step as import makes it (`pushUndo({ extract: layer, at, edits: [] })`, `redoStack.length = 0`), with a
   label "<plugin name>: <name>" in History (`describeUndo` needs to know the step came from a plugin: add a `say` on
   the step, as other steps carry their words).
8. Select it, `rebuild()`, `scheduleSave()`; answer `{ uid, count, at }`.

## 6. The panel

`#plugin-side`, a floating panel in Blockbrush's look (like the Photo panel: dragged by its head, tucked to a tab).
Its head: the plugin's name, "reviewed" or "not reviewed", a Stop button, ×. Closing it stops the plugin (`why:
"closed"`); Stop does too (`why: "stop"`).

Fields are drawn from the description, every string through `esc()` or set as `textContent`, every number clamped:

| kind | drawn as |
|---|---|
| `number` | an `input.scrub` number field (`scrubField`): sends `panel.change` on Enter / blur / drag end |
| `slider` | a range input with its value beside it; `panel.change` on release |
| `toggle` | a tick box |
| `choice` | a `.seg` row for up to 4 options, else a select |
| `text` | a text input, `maxLength`; `panel.change` on Enter / blur |
| `block` | a swatch button (`swBg`) opening the block picker; `only` filters it (full blocks, stairs, slabs) |
| `note` | a paragraph |
| `list` | rows: swatch (`swBg` of the block, when it's one), text, value right-aligned; scrolls past ~12 rows |
| buttons | the panel's foot, `primary` as the main button |

Settings' values live in the router (so `values` is always the panel's state), not in the plugin. Keys typed in the
panel's fields stay there (the "keys with a control focused" rule). Esc closes a focused field's edit, not the panel.

Several plugins share one panel, with a tab each.

## 7. Debug and tests

`?debug`: plugins from `http://localhost`; `log` notes in the console as `[plugin <id>] …`; hooks
`__bb.plugins` = `{ load(url), run(id), stop(id), list(), send(id, message), last(id) }` (send a raw message and read
the last answers, for the tests).

Tests (`tests/plugins/` holds our test plugins, written for the tests, not copies of the examples):
- `tests/plugin-api-test.js`: load (reviewed and not, with a local index), the prompt's text, handshake, each call and
  its errors, limits (rate, sizes, palette, block names), `objects.add` as one undo step named in History, a read of
  a selection and of a build with hidden objects and a levels cut, panel fields and events, stop on build switch.
  Screenshots of the prompt and a panel in `tests/out/`.
- `tests/plugin-sandbox-test.js`: a hostile plugin tries `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts` of a
  URL, `indexedDB.open`, `localStorage`, `parent.document`, `top.location`, a nested Worker that fetches, and a
  `while (true) {}`; each must fail and the page stay responsive (Stop works). Run it in Chrome; the Safari and
  Firefox checks are by hand (list them in the test's header).
- `tests/csp-test.js`: no violations with a plugin running (also `CSP_PAGE=deploy/index.html`).
- `tests/file-safety-test.js`: a manifest with HTML in its name and description shows as text.

Then a CLAUDE.md section "Plugins" with the above in short, and the README here moves from "not built yet" to how to
load one.

## 8. Order of work

1. The sandbox alone (§1) and its test: frame, boot, Worker, port, Stop, the escape attempts, the CSP hash. The rest
   rests on it; if a browser fails it, stop there and rethink that browser.
2. The router (§3) with `info`, `notify`, `close`, the handshake and keep-alive.
3. Loading (§2): the dialog, prompt, index lookup, IndexedDB store, the Plugins menu and ⌘K.
4. Reading (§4), then adding (§5).
5. The panel (§6).
6. The tests in full, the Privacy line, CLAUDE.md, this repo's README.
