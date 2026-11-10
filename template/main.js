// A Blockbrush plugin. It runs in a sandbox and talks to Blockbrush only through the `blockbrush` global
// (docs/api.md). This one shows a panel and says how many blocks are selected when you press its button.
// Keep the permissions in plugin.json to what the code uses.

(async () => {
  await blockbrush.panel.show({
    title: "My plugin",
    fields: [{ id: "tip", kind: "note", text: "Select some blocks, then press Count." }],
    buttons: [{ id: "count", label: "Count", primary: true }]
  });

  blockbrush.on("panel.button", async ({ id }) => {
    if (id !== "count") return;
    const sel = await blockbrush.selection.read();
    blockbrush.notify(sel.count ? `${sel.count} blocks selected` : "Nothing selected");
  });
})();
