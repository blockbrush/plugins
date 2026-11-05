# Blockbrush plugins

Plugins add tools to [Blockbrush](https://blockbrush.app), written by anyone. **Not built yet:** this repo
holds the plan, a template and the list of reviewed plugins, ready for when the plugin API lands.

## How plugins will work

- A plugin is a URL. Blockbrush loads it when the player says yes, from any host that lets a page read the
  file (GitHub raw files work), so plugins live in their authors' own repos, not here.
- Each runs sandboxed, in an iframe or worker with no access to the page, the player's saved builds or the
  network. It talks to Blockbrush only through a small, checked API ([docs/api.md](docs/api.md)), and anything
  sensitive asks the player first.
- Plugins listed in `index.json` were read by a person and get a "reviewed" mark. Any other URL still loads,
  with a plainer warning: the sandbox is what protects players, not the list.

## Layout

```
docs/api.md          the plugin API (draft)
template/            copy this to start a plugin: plugin.json (what it is, what it asks for) and main.js
examples/            small plugins of our own, as examples
index.json           reviewed plugins: name, author, what it asks permission for, its URL
```

## Getting a plugin listed

Open a pull request adding it to `index.json`. Someone reads its code and checks what it asks permission for
before merging. Each new version needs a new review, so list a URL that points at a fixed version (a tag or
commit), not a branch.

## Licence

MIT ([LICENSE](LICENSE)): the docs, template and examples can be used freely. Plugins listed here keep their
own authors' licences.
