# Spoiler Shield

Hides spoilers by **meaning, not keywords** on YouTube, Reddit and X — built for #BuildHybridAI 2026 with **Firebase AI Logic hybrid inference**.

- You tell it where you are: *"Hollow Tide — watched up to S1E4"*.
- The **cloud** (Gemini via Firebase AI Logic, `ONLY_IN_CLOUD`) builds a *spoiler profile* **once**: what happens after your point, plus the names that make a post "about the show". Episode synopses come from Wikipedia as plain data, so it works for shows newer than the model.
- On every page, a **local prefilter** clears everything unrelated instantly, and **Gemini Nano on your device** (`PREFER_ON_DEVICE`) judges the rest in batches. Your feed never leaves your computer.
- No Gemini Nano on this machine? The same call falls back to the cloud, and the popup says so.

> Thousands of private on-device checks, one cloud call.

## Where Firebase AI Logic is used
| File | What |
|---|---|
| `web/src/ai.ts` | `getAI` + `GoogleAIBackend`, App Check, the hybrid judge model (`InferenceMode.PREFER_ON_DEVICE`, JSON `responseConstraint` on-device / `responseJsonSchema` in the cloud), the cloud profile model, `initializeDeviceModel()` |
| `web/src/engine.ts` | Engine page the extension embeds; routes `judge` / `buildProfile` calls |
| `extension/src/content.ts` | Blur-first feed scanning, local prefilter, batching, `inferenceSource` → counters |

## Architecture
```
content script (YouTube / Reddit / X / demo feed)
   │ items about a shielded show            ▲ verdicts
   ▼                                         │
service worker ──▶ offscreen document ──▶ iframe: hosted engine page (Firebase Hosting)
                                            ├─ Firebase AI Logic: judge (Nano on-device → cloud fallback)
                                            ├─ Firebase AI Logic: spoiler profile (cloud)
                                            └─ App Check (reCAPTCHA Enterprise; debug token on localhost)
```
The engine is a normal web page because App Check's reCAPTCHA provider needs a web origin; the iframe gets `allow="language-model"` so Chrome's on-device model is reachable.

## Run it locally
1. `npm install`
2. Copy `config.example.json` → `config.json` and fill in your Firebase web config, a reCAPTCHA Enterprise site key and an App Check debug token (register it in Firebase console → Security → App Check → Apps → ⋮ → Manage debug tokens).
3. `npm run build` then `npm run serve` (serves the engine + demo at http://localhost:5050).
4. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `extension/dist`.
5. Click the extension → **Try the demo feed**.

On-device inference needs desktop Chrome 139+ with Gemini Nano (22 GB free disk; GPU > 4 GB VRAM or 16 GB RAM + 4 cores). Open `setup.html` and click **Download Gemini Nano** once. Without it, everything still works through the cloud.

## Eval
`eval.html` runs 24 labeled feed items for a fictional show through the real pipeline and through a keyword blocker, and prints how many spoilers each caught and how many safe items each wrongly hid.

## License
Apache-2.0
