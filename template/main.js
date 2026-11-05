// A Blockbrush plugin (draft: the API isn't built yet, so this only shows the message pattern).
// It runs sandboxed and talks to Blockbrush by postMessage: { id, call, args } out, { id, result | error } back.
let next = 0;
const waiting = new Map();
self.addEventListener('message', e => {
  const { id, result, error } = e.data || {};
  if (!waiting.has(id)) return;
  const { ok, fail } = waiting.get(id); waiting.delete(id);
  error ? fail(new Error(error)) : ok(result);
});
const call = (name, args) => new Promise((ok, fail) => {
  const id = ++next; waiting.set(id, { ok, fail });
  (self.parent || self).postMessage({ id, call: name, args }, '*');
});

// What the plugin does, once the API exists. For example:
// const blocks = await call('selection');
// await call('notify', { text: `${blocks.length} blocks selected` });
