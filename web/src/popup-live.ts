// The extension's own popup, opened from the toolbar icon of the try-it window. It talks to the content script running in
// that window (web/src/live.ts stands in for the extension APIs there), so what you change here changes the feed.
export {};
const win = parent.document.getElementById('win') as HTMLIFrameElement;
const api = (win.contentWindow as any).paApi;

(window as any).chrome = Object.assign((window as any).chrome ?? {}, {
  ...api,
  storage: {
    ...api.storage,
    onChanged: {
      addListener: (l: unknown) => {
        api.storage.onChanged.addListener(l);
        addEventListener('pagehide', () => api.storage.onChanged.removeListener(l)); // closed popups must not be called
      },
    },
  },
  tabs: {
    query: async () => [{ id: 1 }],
    create: ({ url }: { url: string }) => { if (!url.endsWith('/demo.html')) open(url, '_blank', 'noopener'); }, // the demo is already open behind
  },
  scripting: {
    executeScript: async () => {
      const d = win.contentDocument!;
      const texts = [d.querySelector('[data-ss-watching]')?.textContent, d.querySelector('h1')?.textContent, d.title];
      return [{ result: texts.map((s) => (s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean) }];
    },
  },
});
await import('../../extension/src/popup');
