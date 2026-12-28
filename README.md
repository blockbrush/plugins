# Blockbrush plugins

Plugins add tools to [Blockbrush](https://blockbrush.app), the Minecraft build planner in the browser, and anyone can
write one: a new shape for the Shape tool, a counter for what a build needs, a tool for a kind of build Blockbrush
doesn't know yet.

This repo holds the plugin API ([docs/api.md](docs/api.md)), a template, nine plugins of our own and the list of
reviewed plugins, which is the shelf you see in Blockbrush.

## Using one

Open Plugins (the puzzle piece in the top bar), press **Get** on the ones you want, then **Use it**, and its panel opens. From then on it's under the
puzzle piece among the tools, or beside Photo | Video if it's for videos. Try **Explosion**:
click your build and it blows a crater there, by the game's own rules. Undo brings the blocks back.

A plugin that isn't on the shelf loads by the address of its `plugin.json` (a GitHub file works), pasted under
**Load your own, or one by its address** in the same window. One of your own needs no address: **From this computer…** there
takes its two files. It stays in your browser, private: nothing is uploaded, and nobody else sees it. Plugins need a computer or a tablet; phones have no room for the panel.

## What a plugin is

Two files at a web address:

- `plugin.json`: its name, author, version, and what it asks permission for.
- `main.js`: its code, written against the `blockbrush` API: read the selected blocks, take clicks on the build, add or
  change blocks, show a small panel of settings, show a message.

The simplest kind is a **shape**: its settings and one function that turns them into blocks. Blockbrush does the placing, the
undo and changing it again later. [A whole one](docs/api.md#your-first-plugin) is about 15 lines.

A **brush** is the same for Build, Paint and Sculpt: its settings and one function that gives the blocks round one spot. Blockbrush does
the strokes, the preview, symmetry and undo. [How](docs/api.md#brushes).

A **motion** is the same for videos: its settings and one function that turns them into movement, of a whole object or of each of
its blocks. Blockbrush does the bar on the timeline, the playing and the video. [How](docs/api.md#motions).

Plugins live in their authors' own repos, not here.

## Making one

1. Copy [template/](template/) into a repo of your own.
2. Fill in `plugin.json` and write `main.js`. [docs/api.md](docs/api.md) starts with a
   whole one and then has every call; the [examples](examples/) show shapes, a brush, motions, click tools and more.
3. Load it in Blockbrush: **From this computer…** under **Load your own**, picking both files (again after each change). That's
   all a private plugin needs. To give it to others, push it and hand out the raw address of your `plugin.json`.

While you work on it, open Blockbrush with `?debug` and it also loads plugins from `http://localhost`, and shows your
plugin's errors. `node scripts/serve.js` here serves the plugins in [examples/](examples/) that way.

## Getting it listed

Listed plugins get a "reviewed" mark in Blockbrush. To be listed, open a pull request here that adds your plugin to
[index.json](index.json) ([index.schema.json](index.schema.json) has the fields):

- `url` is the raw address of your `plugin.json` **pinned to a commit**
  (`https://raw.githubusercontent.com/you/repo/<40-character commit>/plugin.json`), so what was reviewed can't change.
- `sha256` is your main script's (`shasum -a 256 main.js`).
- `picture`, if you like: a picture for its card, a file beside your `plugin.json` (16:9, 800 × 450 is plenty, at
  most 300 KB). Take it in Blockbrush without a texture pack: the game's own textures can't go in this repo.
- `permissions` are exactly the ones your `plugin.json` asks for.
- `tags`, if it has any, are the same as in your `plugin.json`.

`node scripts/check.js --fetch` checks all of that, and runs on every pull request. Then someone reads your code.
Merging is the review. Each new version is a new pull request: Blockbrush only shows the mark while the files it
fetched match the entry, byte for byte.

## Is it safe?

The short version: a plugin can only touch what you let it, and never your other builds, your files or the internet.

- **It runs in a sealed box.** Blockbrush runs each plugin in a sandbox inside the page: it can't see or change the
  page, can't read your saved builds or settings, and can't connect to the internet, so anything it reads stays
  on your computer.
- **It can only ask.** Everything a plugin does goes through a short list of calls, and Blockbrush checks every one.
  It can't draw on the page either: it describes a panel and Blockbrush draws it, so a plugin can't fake a Blockbrush
  dialog or a sign-in box.
- **You say yes first.** Before it loads, you see what it asks for, and loading it is your yes to that list. A new
  version that wants more asks again. You can take your yes back in its menu. Anything it does to a build is one step
  you can undo.
- **You can stop it.** Its panel has a Stop button, and a plugin stuck in a loop can't freeze Blockbrush.
- **Reviewed means a person read it.** The mark says someone read that exact version's code. Plugins that aren't
  listed still load, with a plainer warning: the sandbox protects you either way, the review just adds a pair of eyes.

[docs/sandbox.md](docs/sandbox.md) has the technical side.

## Layout

```
docs/api.md          the plugin API, version 1
docs/client.js       the `blockbrush` global plugins get, in full
docs/sandbox.md      how Blockbrush keeps plugins sealed off
template/            copy this to start a plugin
examples/            explosion and who-can-spawn (click tools), spiral-stairs (a shape), motion-pack (four motions) and more
index.json           reviewed plugins; its rules in index.schema.json
scripts/check.js     checks index.json and the manifests here (--fetch: the listed plugins too)
scripts/serve.js     serves examples/ to a Blockbrush on your computer, to try them
scripts/spawn-facts/  asks your own copy of the game whether who-can-spawn's facts are still right
```

## Licence

MIT ([LICENSE](LICENSE)): the docs, template and examples can be used freely, also in your own plugins. Plugins
listed here keep their authors' own licences. The icons of our own plugins are [Tabler Icons](https://tabler.io/icons)
(MIT, copyright (c) 2020-2024 Paweł Kuna).
