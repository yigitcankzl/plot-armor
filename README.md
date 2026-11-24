# Plot Armor

**Hides TV and sports spoilers by meaning, not keywords — on YouTube, Reddit and X.** (Verified live on YouTube and on Reddit/X search results; other Reddit/X pages are less tested.) You say where you are ("Severance, watched up to S2E4", or "the match tonight"). The cloud learns once what would spoil it; then every related post and thumbnail you scroll past is judged by Gemini Nano on your own computer when Chrome has it, or by Gemini in the cloud with your consent when it doesn't. Built with **Firebase AI Logic hybrid inference** for #BuildHybridAI 2026.

![Demo feed with spoilers hidden](assets/feed.png)

## Try it in 3 steps
1. Install the extension: Chrome Web Store link _(pending review)_ — or download [plot-armor.zip](https://buildhybrid-spoiler.web.app/plot-armor.zip) from the site (https://buildhybrid-spoiler.web.app), unzip it and load it unpacked; or build it from this repo: run `npm install && npm run build:prod`, then Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `extension/dist`.
2. Click the extension icon → **Try it on the demo feed** (no account needed). It opens three made-up sites (Testcard for videos, Murmur for posts, Longtable for a forum) at https://buildhybrid-spoiler.web.app/demo.html with a fictional show ("Hollow Tide", watched up to episode 4) and a fictional match.
3. If the popup says **Cloud (no on-device AI)**, either click **Allow cloud checks**, or **Enable on-device AI** on a machine that can run Gemini Nano (desktop Chrome, 22 GB free disk, GPU with more than 4 GB VRAM or 16 GB RAM).

Spoilers stay blurred with a notice card ("Talks about events after S1·E4"); trailers, earlier episodes and unrelated videos stay visible. Press **Where was I?** in the popup for a recap of what you have already watched.

## What it does
- **Meaning, not keywords.** Catches "THAT ending 😳" or "RIP to the best character" and leaves alone a review of an episode you have seen, a cast interview, or a jacket review that happens to share a character's name.
- **Knows your episode.** The spoiler profile is built from Wikipedia episode summaries split at your progress, so it can cover shows newer than the model when Wikipedia has episode summaries (the popup shows where a profile came from). "I watched E5" moves the boundary.
- **Pages about your show.** On a page that is itself about the show (a hashtag search, a fan forum, a search for the show), posts that never name it ("so the doctor was behind everything??") are judged too, not cleared by the name filter.
- **Thumbnails too (YouTube and the demo feed).** Items whose text looks safe get their thumbnail checked: a gravestone or a scoreboard spoils as much as a title.
- **Knows what you're watching.** Open an episode (a YouTube video titled "S2E3", the demo player, or any tab via **What am I watching here?**) and it asks: *move my spoiler line to E5?* or, for a show you don't protect yet, *hide spoilers after this episode?* One tap; it never changes anything on its own. The episode number comes from the title by rule; Gemini (on-device first) only reads the show's name.
- **Match mode.** Scores, goals and red cards stay hidden until you mark the match watched.
- **Where was I?** A recap written only from the episodes you have already watched.
- **Live panel.** Shows on the page what was cleared locally, what the model checked, where (on this device or in the cloud), how long it took and how many bytes of your feed were sent.

## How it uses Firebase AI Logic (hybrid inference)
| Task | How often | Where | Code |
|---|---|---|---|
| Name filter: is this item about a shielded show at all? | every item | this device, no model | `shared/prefilter.ts` |
| Judge posts (batches of 12, JSON verdicts) | every related item | `InferenceMode.PREFER_ON_DEVICE` → Gemini Nano, cloud fallback | `web/src/ai.ts` `judge()` |
| Judge thumbnails (image input) | related items that passed the text check | `PREFER_ON_DEVICE` with image input | `web/src/ai.ts` `judgeImage()` |
| Spoiler profile (names + facts after your episode) | once per show / episode | `InferenceMode.ONLY_IN_CLOUD` | `web/src/ai.ts` `buildProfile()`, `buildMatchProfile()` |
| "What am I watching?": show name from a page title with an episode number | once per page you open | `PREFER_ON_DEVICE` (your viewing stays on the device when Nano runs) | `web/src/ai.ts` `identify()`, `extension/src/watching.ts` |
| "Where was I?" recap | on request | `ONLY_IN_CLOUD` | `web/src/ai.ts` `recap()` |

- Structured output on both paths: `onDeviceParams.promptOptions.responseConstraint` (on-device) and `inCloudParams.generationConfig.responseJsonSchema` (cloud).
- `response.inferenceSource` drives the "Checked on this device / in the cloud" label, the live panel and the counters.
- `initializeDeviceModel()` starts the Gemini Nano download from a click on `setup.html`.
- **Firebase App Check** (reCAPTCHA Enterprise) protects AI Logic; a debug token is used only on localhost and is never bundled in public builds.
- **Consent:** if the browser has no on-device model, feed text and thumbnails go to the cloud only after the user clicks **Allow cloud checks** (checked in `web/src/engine.ts`, because the SDK sends every mode to the cloud when the browser has no `LanguageModel` API at all).

## Architecture
![Architecture](assets/architecture.png)

The extension's offscreen document embeds our hosted engine page in an iframe (`allow="language-model"`), because App Check's reCAPTCHA provider needs a normal web origin — the same offscreen + iframe pattern Firebase documents for [Auth in Chrome extensions](https://firebase.google.com/docs/auth/web/chrome-extension). All decision logic (what to scan, when to blur) stays in the extension package. Text checks fail closed (an unchecked item stays hidden); a thumbnail that can't be read falls back to the text verdict.

## Results (eval page, cloud judge)
`eval.html` runs labeled feeds through the real pipeline (name filter → episode markers → judge) and through a keyword blocker set up the way a typical user would (case-insensitive "contains" on the title and main names).

**Held-out set: 141 real YouTube titles** from 8 Severance searches (collected Nov 21, 2026), labelled by hand from Wikipedia's episode summaries *before* running the model, for a viewer at S2E4. 43 ambiguous titles (whole-season reviews, fan edits) are left out of the score.

| Real YouTube titles (57 spoilers, 41 safe) | Spoilers caught | Safe items wrongly hidden |
|---|---|---|
| Plot Armor, 3 runs | **50–55 / 57 (88–96%)** | **0–1 / 41 (0–2%)** |
| Keyword blocker | 57 / 57 | 41 / 41 — every title says "Severance", so it hides the whole feed |

Typical misses are scene titles that never say which episode they are from ("Irving & Burt Finally Share Dinner"). Titles with explicit markers ("S2E5", "2x07") are decided by a rule, no model.

Hand-written sets (titles we wrote to cover tricky cases):

| Test set | Spoilers caught | Safe items wrongly hidden |
|---|---|---|
| Severance, watched to S2E4 (48 items, profile from Wikipedia) — Plot Armor | **20 / 20** | **1 / 28** |
| Severance — keyword blocker | 19 / 20 | 19 / 28 |
| Hollow Tide, fictional, watched to S1E4 (24 items) — Plot Armor | **8–9 / 9** (6 runs) | **0–1 / 15** |
| Hollow Tide — keyword blocker | 6 / 9 | 8 / 15 |

Hand-written sets: three runs on Nov 18 and one on Nov 21 (with the episode-marker rule) gave the same Severance score; on Nov 21 Hollow Tide hid one more safe item (8/9 caught, 1/15 hidden). Honest limits: both hand-written sets were written and labelled by us (Hollow Tide is fictional on purpose; the Severance titles were written from Wikipedia's episode summaries), the one Hollow Tide miss is a post that never names the show, and these numbers come from the cloud fallback (`gemini-3.5-flash-lite`) — the on-device run is still to be measured.

![Recap](assets/recap.png)

The cloud side uses `gemini-3.5-flash-lite`; when its free quota runs out or it is overloaded, `gemini-3.1-flash-lite` answers. Measured on the same 98 real titles on 2026-11-24, the second model alone caught 53–55 of 57 and hid 2–3 of 41 (3 runs, two prompt versions).

The window on the [landing page](https://buildhybrid-spoiler.web.app) runs the extension's own content script in the page. Sample posts replay verdicts recorded once per episode (`web/src/recorded.ts`, mistakes left in); posts typed by the visitor are judged live.

## Run locally
1. `npm install`
2. Copy `config.example.json` → `config.json`: Firebase web config, reCAPTCHA Enterprise site key, an App Check debug token (register it in Firebase console → App Check → Manage debug tokens).
3. `npm run build && npm run serve` → engine and demo at http://localhost:5050
4. Load `extension/dist` unpacked; open the popup → **Try it on the demo feed**.

Production: `npm run deploy` (Firebase Hosting) and `npm run build:prod` for the store package.

## Privacy
Your shows, progress and settings stay in `chrome.storage.local`. With Gemini Nano, feed content is judged on your computer; without it, titles and thumbnails of related posts go to Gemini only after you allow cloud checks (the live panel and popup show how many bytes were sent). Details: [privacy policy](https://buildhybrid-spoiler.web.app/privacy.html).

## Third-party material
Demo site icons: [Tabler Icons](https://github.com/tabler/tabler-icons) (MIT, © Paweł Kuna). Demo photos: CC0, from Wikimedia Commons, listed in `web/public/img/demo/CREDITS.md`. If the live profile build for the demo show fails (rate limit, offline), the extension uses a profile saved from an earlier real run (`shared/demo-profile.ts`) and says so in the popup.

## License
Apache-2.0
