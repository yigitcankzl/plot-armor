// Builds the Chrome extension (extension/dist) and the hosted engine/demo pages (web/public/js).
// Usage: node build.mjs [--watch]   (ENGINE_ORIGIN=... for a production build)
import * as esbuild from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const cfgPath = existsSync('config.json') ? 'config.json' : 'config.example.json';
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
// ENGINE_ORIGIN=https://<project>.web.app node build.mjs → production build (store package, hosted engine).
if (process.env.ENGINE_ORIGIN) {
  cfg.engineOrigin = process.env.ENGINE_ORIGIN;
  cfg.appCheckDebugToken = ''; // never ship the debug token in a public build
}
if (cfgPath !== 'config.json') console.warn('! config.json missing — using config.example.json (fine for the extension with ENGINE_ORIGIN; a self-hosted engine needs your own Firebase config)');

const define = {
  __FIREBASE_CONFIG__: JSON.stringify(cfg.firebase),
  __RECAPTCHA_SITE_KEY__: JSON.stringify(cfg.recaptchaEnterpriseSiteKey || ''),
  __ENGINE_ORIGIN__: JSON.stringify(cfg.engineOrigin),
  __APPCHECK_DEBUG_TOKEN__: JSON.stringify(cfg.appCheckDebugToken || ''),
  __ALLOWED_EXTENSIONS__: JSON.stringify(cfg.allowedExtensionIds || []),
};
const common = { bundle: true, target: 'chrome139', define, logLevel: 'info', sourcemap: true };

// Extension: content script must be a classic script (IIFE); the rest can be ESM.
rmSync('extension/dist', { recursive: true, force: true });
mkdirSync('extension/dist', { recursive: true });
cpSync('extension/static', 'extension/dist', { recursive: true }); // manifest, html, css
const mf = 'extension/dist/manifest.json'; // the demo feed page lives on the engine origin
writeFileSync(mf, readFileSync(mf, 'utf8').replaceAll('__ENGINE_ORIGIN__', cfg.engineOrigin.replace(/:\d+$/, '')) /* match patterns take no port */);

cpSync('extension/static/popup.html', 'web/public/js/popup/popup.html'); // the same window opens the real popup
cpSync('extension/static/popup.css', 'web/public/js/popup/popup.css');
cpSync('extension/static/content.css', 'web/public/js/content.css'); // the try-it window on the landing page uses the same cards

const builds = [
  { ...common, entryPoints: ['extension/src/content.ts'], outfile: 'extension/dist/content.js', format: 'iife' },
  { ...common, entryPoints: ['extension/src/background.ts'], outfile: 'extension/dist/background.js', format: 'esm' },
  { ...common, entryPoints: ['extension/src/offscreen.ts', 'extension/src/popup.ts'], outdir: 'extension/dist', format: 'esm' },
  { ...common, entryPoints: ['web/src/popup-live.ts'], outfile: 'web/public/js/popup/popup.js', format: 'esm' },
  { ...common, entryPoints: ['web/src/engine.ts', 'web/src/setup.ts', 'web/src/demo.ts', 'web/src/eval.ts'], outdir: 'web/public/js', format: 'esm' },
];

if (process.argv.includes('--watch')) {
  for (const b of builds) await (await esbuild.context(b)).watch();
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
