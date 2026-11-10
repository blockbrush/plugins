# Blockbrush plugins

Plugins add tools to [Blockbrush](https://blockbrush.app), the Minecraft build planner in the browser, and anyone can
write one: a generator for spiral stairs, a counter for what a build needs, a tool for a kind of build Blockbrush
doesn't know yet.

**Status:** the plugin API is designed ([docs/api.md](docs/api.md)) but not built into Blockbrush yet. This repo holds
the API, a template, two example plugins and the list of reviewed plugins, ready for when it lands.

## What a plugin is

Two files at a web address:

- `plugin.json`: its name, author, version, and what it asks permission for.
- `main.js`: its code, written against the `blockbrush` API: read the selected blocks, add blocks as a new object,
  show a small panel of settings, show a message.

The player loads a plugin by pasting the address of its `plugin.json` (a GitHub file works) into Blockbrush.
Blockbrush shows what it is and what it asks for, and loads it only if the player says yes. Plugins live in their
authors' own repos, not here.

## Making one

1. Copy [template/](template/) into a repo of your own.
2. Fill in `plugin.json` and write `main.js`. [docs/api.md](docs/api.md) has every call; the
   [examples](examples/) show a generator and a read-only tool.
3. Push it, and load it in Blockbrush with the raw address of your `plugin.json`.

While you work on it, open Blockbrush with `?debug` and it also loads plugins from `http://localhost`, and shows your
plugin's errors.

## Getting it listed

Listed plugins get a "reviewed" mark in Blockbrush. To be listed, open a pull request here that adds your plugin to
[index.json](index.json) ([index.schema.json](index.schema.json) has the fields):

- `url` is the raw address of your `plugin.json` **pinned to a commit**
  (`https://raw.githubusercontent.com/you/repo/<40-character commit>/plugin.json`), so what was reviewed can't change.
- `sha256` is your main script's (`shasum -a 256 main.js`).
- `permissions` are exactly the ones your `plugin.json` asks for.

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
- **You say yes first.** Before it loads, you see what it asks for. Reading your whole build or adding blocks asks
  again the first time it happens. Anything it adds is one step you can undo.
- **You can stop it.** Its panel has a Stop button, and a plugin stuck in a loop can't freeze Blockbrush.
- **Reviewed means a person read it.** The mark says someone read that exact version's code. Plugins that aren't
  listed still load, with a plainer warning: the sandbox protects you either way, the review just adds a pair of eyes.

[docs/host-plan.md](docs/host-plan.md) has the technical side.

## Layout

```
docs/api.md          the plugin API, version 1
docs/client.js       the `blockbrush` global plugins get, in full
docs/host-plan.md    what Blockbrush itself needs, to run plugins
template/            copy this to start a plugin
examples/            spiral-stairs (a generator) and block-stats (read only)
index.json           reviewed plugins; its rules in index.schema.json
scripts/check.js     checks index.json and the manifests here (--fetch: the listed plugins too)
```

## Licence

MIT ([LICENSE](LICENSE)): the docs, template and examples can be used freely, also in your own plugins. Plugins
listed here keep their authors' own licences.
