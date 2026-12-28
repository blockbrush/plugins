# How Blockbrush runs a plugin safely

For anyone who wants to know what stands between a plugin and their builds. [api.md](api.md) has the calls themselves.

## The box

```
Blockbrush ──MessagePort──▶ Worker (client.js + the plugin's main.js)
     │                         ▲
     └─ hidden <iframe sandbox="allow-scripts">   starts the Worker and hands it the port
```

- **A frame of its own.** Each running plugin gets one hidden frame with only `sandbox="allow-scripts"`. Its origin matches
  nothing, so it shares nothing with blockbrush.app: no saved builds, no storage, no cookies, no page, no other tabs.
- **No network.** The frame's Content Security Policy is `default-src 'none'; connect-src 'none'`, with scripts only from
  a one-time nonce and `blob:`. The Worker made inside it takes that policy on, so `fetch`, `XMLHttpRequest`, `WebSocket`
  and `importScripts` from an address all fail.
- **A thread of its own.** The plugin's code runs in a Worker, so a loop that never ends can't freeze Blockbrush.
  Stopping a plugin removes the frame, and the Worker ends with it.
- **Tried first.** Before the first plugin of a visit, Blockbrush tries the box from inside. If anything gets out to the
  network, plugins stay off in that browser.

## The one way out

A single `MessagePort` joins the plugin to Blockbrush. Everything that comes through it is treated as a stranger's:

- Only the calls in [api.md](api.md) exist, and each one's arguments are checked for type, size and range.
- A call needs its permission in `plugin.json`. Loading a plugin is the player's yes to what it lists; reading the whole
  build, adding blocks and changing blocks are asked about again only after "Ask me again" in its menu.
- Calls are limited in rate and size. A plugin that floods the port or keeps sending nonsense is stopped.
- Answers are fresh copies of plain data, never Blockbrush's own objects.
- Block names have to be blocks the game has.
- A plugin never sees your files. It gets one only when you pick it with a button in its panel, and only that file's name and
  contents. When it has a file for you, you're asked each time, with the name and size, and it only goes to your downloads.

## What you see

Plugins never put anything on screen themselves. They describe a panel and Blockbrush draws it, with every name and text
shown as text, never as HTML. So a plugin can't imitate a Blockbrush dialog or a sign-in box.

Every change to a build is one undo step, named after the plugin in History. Locked objects, levels hidden by the slider
and blocks outside your selection are left alone, as your own tools leave them.

## What is kept

What a motion plugin works out for a video is kept in the build as plain numbers, checked when they're made and again when the build is opened. Playing
it runs none of the plugin's code.

Blockbrush keeps a copy of a plugin's two files in your browser, so it works offline. What runs is that copy, checked
against the SHA-256 it was listed with. A reviewed plugin moves to a newer version once that version is reviewed and
listed too. One loaded by its address changes only when you check it for an update and say yes; your
own, from files on your computer, only when you pick them again.

A plugin may keep a little for next time, its settings or a list you made, up to 64 KB beside its copy. No other plugin can read
it, not even one with the same id from another address, and it goes when you remove the plugin.

Plugins belong to the browser, not to a build: they aren't in project files or backups, and neither is what they keep.

Found a way out of the box? Please write to hello@blockbrush.app rather than opening an issue.
