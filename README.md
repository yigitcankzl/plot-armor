# Plot Armor

**Hides TV and sports spoilers by meaning, not keywords — on YouTube, Reddit and X.** (Verified live on YouTube and on Reddit/X search results; other Reddit/X pages are less tested.) You say where you are ("Severance, watched up to S2E4", or "the match tonight"). The cloud learns once what would spoil it; then every related post and thumbnail you scroll past is judged on your own computer by Chrome's on-device model (Gemini Nano, or Gemma 4 with a flag). Posts that model isn't sure about go to Gemini in the cloud only if you allow it; without an on-device model, the cloud judges them, also only with your consent. Built with **Firebase AI Logic hybrid inference** for #BuildHybridAI 2026.

**Demo video (2:23):** https://youtu.be/vMc1Efmm1uQ · **Try it in your browser:** https://buildhybrid-spoiler.web.app

![Demo feed with spoilers hidden](assets/feed.png)

## Try it in 3 steps
1. Install the extension: Chrome Web Store link _(pending review)_ — or download [plot-armor.zip](https://buildhybrid-spoiler.web.app/plot-armor.zip) from the site (https://buildhybrid-spoiler.web.app), unzip it and load it unpacked; or build it from this repo: run `npm install && npm run build:prod`, then Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `extension/dist`.
2. Click the extension icon → **Try it on the demo feed** (no account needed). It opens three made-up sites (Testcard for videos, Murmur for posts, Longtable for a forum) at https://buildhybrid-spoiler.web.app/demo.html with a fictional show ("Hollow Tide", watched up to episode 4) and a fictional match.
3. If the popup says **Cloud (no on-device AI)**, either click **Allow cloud checks**, or **Enable on-device AI** on a machine that can run it (desktop Chrome, 22 GB free disk, GPU with more than 4 GB VRAM or 16 GB RAM).
   **Recommended: Gemma 4.** Enable `chrome://flags/#gemma4-for-built-in-ai` (Chrome 158), relaunch, then download the model (2.4 GB) from the setup page. Without the flag Chrome uses Gemini Nano v3 (about 4 GB); the code works with either, Chrome picks the model.

Spoilers stay blurred with a notice card ("Talks about events after S1·E4"); trailers, earlier episodes and unrelated videos stay visible. Press **Where was I?** in the popup for a recap of what you have already watched.

## What it does
- **Meaning, not keywords.** Catches "THAT ending 😳" or "RIP to the best character" and leaves alone a review of an episode you have seen, a cast interview, or a jacket review that happens to share a character's name.
- **Knows your episode.** The spoiler profile is built from Wikipedia episode summaries split at your progress, so it can cover shows newer than the model when Wikipedia has episode summaries (the popup shows where a profile came from). "I watched E5" moves the boundary.
- **Pages about your show.** On a page that is itself about the show (a hashtag search, a fan forum, a search for the show), posts that never name it ("so the doctor was behind everything??") are judged too, not cleared by the name filter.
- **Thumbnails too (YouTube and the demo feed).** Items whose text looks safe get their thumbnail checked: a gravestone or a scoreboard spoils as much as a title.
- **Knows what you're watching.** Open an episode (a YouTube video titled "S2E3", the demo player, or any tab via **What am I watching here?**) and it asks: *move my spoiler line to E5?* or, for a show you don't protect yet, *hide spoilers after this episode?* One tap; it never changes anything on its own. The episode number comes from the title by rule; Gemini (on-device first) only reads the show's name.
- **Safe to read now.** Posts it hid are kept in your browser (text and link, the last 60). When you move your line, they are checked again at the new line, and the ones that are safe now are listed in the popup, so you can read the reactions you skipped.
- **Air night.** When the next episode came out in the last three days (air dates from Wikipedia), it offers once: *hide everything about it until you watch it?* For 48 hours every post that names the show is hidden, no AI needed; recaps of watched episodes still pass. Watching the episode ends it.
- **Match mode.** Scores, goals and red cards stay hidden until you mark the match watched.
- **Where was I?** A recap written only from the episodes you have already watched.
- **Live panel.** Shows on the page what was cleared locally, what the model checked, where (on this device or in the cloud), how long it took and how many bytes of your feed were sent.

## How it uses Firebase AI Logic (hybrid inference)
| Task | How often | Where | Code |
|---|---|---|---|
| Name filter: is this item about a shielded show at all? | every item | this device, no model | `shared/prefilter.ts` |
| Episode rules: "S2E7", "2x07", a later episode's title, an official trailer | every related item | this device, no model | `shared/episodes.ts` |
| Judge posts (JSON verdicts, batches of 6 on-device, 12 in the cloud) | what the rules don't decide | `InferenceMode.PREFER_ON_DEVICE`, cloud when there is no on-device model | `web/src/ai.ts` `judge()` |
| Second looks at one post: reasoned, strict, and grounded in the synopsis sentences closest to it | on-device, before anything is shown | `InferenceMode.ONLY_ON_DEVICE` | `web/src/ai.ts` `judge()`, `shared/retrieve.ts` |
| Referee: the posts the on-device model isn't sure about | only with the viewer's consent | `InferenceMode.ONLY_IN_CLOUD` | `web/src/ai.ts` `judge()` |
| Judge thumbnails (image input) | related items that passed the text check | `PREFER_ON_DEVICE` with image input | `web/src/ai.ts` `judgeImage()` |
| Spoiler profile (names + facts after your episode) | once per show / episode | `InferenceMode.ONLY_IN_CLOUD` | `web/src/ai.ts` `buildProfile()`, `buildMatchProfile()` |
| "What am I watching?": show name from a page title with an episode number | once per page you open | `PREFER_ON_DEVICE` (your viewing stays on the device when an on-device model runs) | `web/src/ai.ts` `identify()`, `extension/src/watching.ts` |
| "Where was I?" recap | on request | `ONLY_IN_CLOUD` | `web/src/ai.ts` `recap()` |

- Structured output on both paths: `onDeviceParams.promptOptions.responseConstraint` (on-device) and `inCloudParams.generationConfig.responseJsonSchema` (cloud).
- `response.inferenceSource` drives the "Checked on this device / in the cloud" label, the live panel and the counters.
- **Escalation by confidence, not only by availability.** The SDK routes by availability; we add: when the looks disagree, or the on-device call fails or times out (the SDK does not fall back on an error), that post is *unsure*. With consent the cloud decides it, without consent it stays hidden.
- On-device answers get length limits (`maxLength`, `maxItems`) and a time limit (`AbortSignal`), because we saw one run away for five minutes.
- Cloud calls are hedged: no answer in 8 s and the second model is asked in parallel.
- `initializeDeviceModel()` starts the model download from a click on `setup.html`.
- **Firebase App Check** (reCAPTCHA Enterprise) protects AI Logic; a debug token is used only on localhost and is never bundled in public builds.
- **Consent:** if the browser has no on-device model, feed text and thumbnails go to the cloud only after the user clicks **Allow cloud checks**; with one, only the unsure posts, after **Allow for unsure posts** (checked in `web/src/engine.ts`, because the SDK sends every mode to the cloud when the browser has no `LanguageModel` API at all).

## Architecture
![Architecture](assets/architecture.png)

The extension's offscreen document embeds our hosted engine page in an iframe (`allow="language-model"`), because App Check's reCAPTCHA provider needs a normal web origin — the same offscreen + iframe pattern Firebase documents for [Auth in Chrome extensions](https://firebase.google.com/docs/auth/web/chrome-extension). All decision logic (what to scan, when to blur) stays in the extension package. Text checks fail closed (an unchecked item stays hidden); a thumbnail that can't be read falls back to the text verdict.

## Results (eval page)
`eval.html` runs labeled feeds through the real pipeline (name filter → episode rules → judge) and through a keyword blocker set up the way a typical user would (case-insensitive "contains" on the title and main names).

### A show the code had never seen: The Last of Us
**148 real YouTube titles** from 8 searches (collected Nov 24, 2026), labelled by hand from Wikipedia's episode summaries for a viewer at S2E3 and **committed before the first model run**. 35 ambiguous titles (whole-season opinions, game footage) are left out.

| 113 scored titles (32 spoilers, 81 safe) | Spoilers caught | Safe items wrongly hidden | Titles that stayed on this computer |
|---|---|---|---|
| Plot Armor, cloud judge, 3 runs (Nov 24) | **29–30 / 32 (91–94%)** | **0–2 / 81 (0–2.5%)** | – |
| Plot Armor, Gemma 4 on-device + cloud referee, 2 runs (Nov 25) | **30–31 / 32 (94–97%)** | **2–5 / 81 (2.5–6%)** | 60 / 113 |
| Plot Armor, Gemma 4 on-device, no cloud, 1 run (Nov 25) | 31 / 32 | 41 / 81 | 113 / 113 |
| Keyword blocker | 30 / 32 | 78 / 81 | 113 / 113 |

In the Gemma runs, rules settled 47 of the 113 titles without a model, Gemma settled 13 by itself and the cloud referee was asked about 53 (one Linux laptop; a post is only shown on-device when every look agrees, so a slower or less sure model sends more to the referee). Without the referee Gemma hides half the safe titles: unsure posts stay hidden by design. Two of the cloud-run misses left out "The" ("Last of us season 1-2 Recap"), so the name filter never sent them to the judge; that is fixed for the Gemma runs, where the judge saw that title and still missed it once.

### Severance (141 real titles, viewer at S2E4, 98 scored) — used for tuning
| 57 spoilers, 41 safe | Spoilers caught | Safe wrongly hidden | Titles that stayed on this computer |
|---|---|---|---|
| Cloud judge, 3 runs | 52–54 / 57 | 0–1 / 41 | – |
| Gemma 4 on-device + cloud referee, 1 run | 55 / 57 | 1 / 41 | 68 / 98 |
| Nano v3 on-device + cloud referee, 2 runs (earlier decision rule) | 54–55 / 57 | 1 / 41 | 66–68 / 98 |
| Gemma 4 on-device, no cloud, 1 run | 56 / 57 | 14 / 41 | 98 / 98 |
| Keyword blocker | 57 / 57 | 41 / 41 | 98 / 98 |

The episode rules and the prompts were written while looking at errors on this set, so these rows flatter us. On-device alone over-hides; that is why the referee exists. Of the 98 titles, rules settle 59 without any model, the on-device model settles 9 by itself and the cloud is asked about the other 30 (Gemma 4 run).

### Hand-written sets
On Hollow Tide (fictional, 24 items, watched to S1E4) the cloud judge caught 8–9 of 9 over six runs and hid 0–1 of 15; Gemma 4 with the referee caught 9 of 9 and hid 0 of 15 (1 run). On the 48-item Severance set the cloud caught 20 of 20 and hid 1 of 28 (Nov 18–21 runs) and 19 of 20 with 0 hidden (Nov 24); Gemma 4 with the referee caught 19 of 20 but hid 8 of 28, because the cloud was overloaded and unsure posts stayed hidden (they are asked again since then). All labels are ours.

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
Your shows, progress, settings and the posts kept for **Safe to read now** stay in `chrome.storage.local`. With an on-device model, feed content is judged on your computer and only posts it isn't sure about can go to Gemini, if you allow it; without one, titles and thumbnails of related posts go to Gemini only after you allow cloud checks (the live panel and popup show how many bytes were sent). Details: [privacy policy](https://buildhybrid-spoiler.web.app/privacy.html).

## Third-party material
Demo site icons: [Tabler Icons](https://github.com/tabler/tabler-icons) (MIT, © Paweł Kuna). Demo photos: CC0, from Wikimedia Commons, listed in `web/public/img/demo/CREDITS.md`. If the live profile build for the demo show fails (rate limit, offline), the extension uses a profile saved from an earlier real run (`shared/demo-profile.ts`) and says so in the popup. If the cloud is down or slower than 25 s, sample posts on the demo feed get the verdict recorded in a real run (`web/src/demo-backup.ts`), labelled "recorded run" on the card; nothing else uses recorded verdicts.

## License
Apache-2.0
