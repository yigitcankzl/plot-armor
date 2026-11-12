// Offscreen document: embeds the hosted engine page and relays RPCs to it.
declare const __ENGINE_ORIGIN__: string;

const pending = new Map<number, (r: unknown) => void>();
let nextId = 0;
let markReady: () => void;
const ready = new Promise<void>((r) => (markReady = r));

addEventListener('message', (e) => {
  if (e.origin !== __ENGINE_ORIGIN__) return;
  if (e.data?.ready) return markReady();
  const done = pending.get(e.data?.id);
  if (done) {
    pending.delete(e.data.id);
    done(e.data);
  }
});

const frame = document.createElement('iframe');
frame.src = `${__ENGINE_ORIGIN__}/engine.html`;
frame.allow = 'language-model'; // Prompt API in a cross-origin iframe needs this
document.body.append(frame);

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.target !== 'offscreen') return;
  ready.then(() => {
    const id = ++nextId;
    pending.set(id, send);
    setTimeout(() => pending.get(id) && (pending.delete(id), send({ ok: false, error: 'engine timeout' })), 90_000);
    frame.contentWindow!.postMessage({ id, method: msg.method, params: msg.params }, __ENGINE_ORIGIN__);
  });
  return true;
});
