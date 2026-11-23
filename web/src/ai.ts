// All model calls go through Firebase AI Logic (firebase/ai). Nothing calls a model API directly.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel, type HybridParams, type Part } from 'firebase/ai';
import type { FeedItem, SpoilerProfile } from '../../shared/types';

declare const __FIREBASE_CONFIG__: Record<string, string>;
declare const __RECAPTCHA_SITE_KEY__: string;
declare const __APPCHECK_DEBUG_TOKEN__: string;

// ponytail: model names are constants; move to Remote Config when we need to switch without a redeploy
// Free-tier quotas (15 requests/min, 500/day) are per model: when the first runs out or is overloaded, the second answers.
const CLOUD_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

const app = initializeApp(__FIREBASE_CONFIG__);
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if (isLocal || !__RECAPTCHA_SITE_KEY__) {
  // Fixed token from config.json (gitignored), registered in Firebase console → App Check → Manage debug tokens.
  // A fixed value matters: the engine runs in a partitioned iframe, so a generated token would differ per context.
  (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = __APPCHECK_DEBUG_TOKEN__ || true;
}
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(__RECAPTCHA_SITE_KEY__ || 'debug-only'),
  isTokenAutoRefreshEnabled: true,
});
const ai = getAI(app, { backend: new GoogleAIBackend() });

const each = (make: (model: string) => HybridParams) => CLOUD_MODELS.map((m) => getGenerativeModel(ai, make(m)));

const english = [{ type: 'text' as const, languages: ['en'] }];

const judgeSchema = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, spoiler: { type: 'boolean' }, why: { type: 'string' } },
        required: ['i', 'spoiler', 'why'],
      },
    },
  },
  required: ['verdicts'],
};

const profileSchema = {
  type: 'object',
  properties: {
    show: { type: 'string' },
    boundary: { type: 'string' },
    terms: { type: 'array', items: { type: 'string' } },
    names: { type: 'array', items: { type: 'string' } },
    seen_summary: { type: 'string' },
    spoilers: { type: 'array', items: { type: 'string' } },
  },
  required: ['show', 'boundary', 'terms', 'names', 'seen_summary', 'spoilers'],
};

/** High-volume, private: runs on Gemini Nano when Chrome has it, otherwise falls back to the cloud. */
const judgeModel = each((model) => ({
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: {
    createOptions: { expectedInputs: english, expectedOutputs: english },
    promptOptions: { responseConstraint: judgeSchema },
  },
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: judgeSchema, temperature: 0 },
  },
}));

const imageSchema = {
  type: 'object',
  properties: { spoiler: { type: 'boolean' }, why: { type: 'string' } },
  required: ['spoiler', 'why'],
};

/** Thumbnails: same hybrid split, with image input (Gemini Nano reads JPEG/PNG on-device). */
const imageJudgeModel = each((model) => ({
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: {
    createOptions: { expectedInputs: [...english, { type: 'image' }], expectedOutputs: english },
    promptOptions: { responseConstraint: imageSchema },
  },
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: imageSchema, temperature: 0 },
  },
}));

/** Generative, long input: the spoiler-free recap is written in the cloud. */
const recapModel = each((model) => ({
  mode: InferenceMode.ONLY_IN_CLOUD,
  inCloudParams: { model, generationConfig: { temperature: 0.4 } },
}));

/** Rare, needs world knowledge + long context: always the cloud. Called once per show/progress. */
const profileModel = each((model) => ({
  mode: InferenceMode.ONLY_IN_CLOUD,
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: profileSchema, temperature: 0 },
  },
}));

let first = 0; // first model with quota left today
/** Free tier: 429 at 15 requests/min or 500/day per model, 500/503 "high demand" under load. Try the other model, then wait. */
async function generate(models: GenerativeModel[], prompt: string | (string | Part)[]) {
  let i = first;
  for (let attempt = 0; ; attempt++) {
    try {
      return await models[i].generateContent(prompt);
    } catch (e) {
      const msg = String((e as Error)?.message);
      const limited = /\[429 /.test(msg);
      const daily = limited && /PerDay/.test(msg);
      if (!(limited || /\[50[03] |high demand|Deadline expired/.test(msg)) || attempt >= 5) throw e;
      if (daily && i === first && first < models.length - 1) first = i + 1;
      if (i < models.length - 1) { i++; continue; } // other model, own quota: no wait
      if (daily && i === first) throw e; // nothing left today
      const hinted = Number(msg.match(/retry in ([\d.]+)s/)?.[1]); // a 429 says how long
      await new Promise((ok) => setTimeout(ok, hinted ? Math.min(hinted, 35) * 1000 : 1500 * 2 ** (attempt >> 1)));
      i = first;
    }
  }
}

export interface ProfileInput {
  title: string;
  boundary: string; // human readable, e.g. "Season 2, episode 4"
  seen: string[]; // synopses the viewer has watched
  unseen: string[]; // synopses after the boundary (the spoilers)
  note?: string;
}

export async function buildProfile(input: ProfileInput, source: SpoilerProfile['source']): Promise<SpoilerProfile> {
  const prompt = `You protect a viewer from spoilers for "${input.title}". They have watched up to: ${input.boundary}.
${input.note ? `Viewer note: ${input.note}\n` : ''}
${input.seen.length ? `ALREADY WATCHED (safe to mention):\n${input.seen.join('\n')}\n` : ''}
${input.unseen.length ? `NOT WATCHED YET (spoilers):\n${input.unseen.join('\n')}\n` : 'No synopses were provided for later episodes: use your own knowledge of the story after the boundary.\n'}
Return JSON:
- show: canonical title.
- boundary: short description of the viewer's point.
- terms: 15-40 words that show a post is about this story: the title and short forms, actors, places, organisations, distinctive objects and phrases.
- names: EVERY named character in the synopses, written the way fans write them in post titles: first names, surnames used alone, nicknames (e.g. "Mark", "Helly", "Ms. Casey"). Include characters who only appear later.
- seen_summary: up to 160 words, what the viewer already knows: the main events, reveals, objects and last scene of EVERY watched episode, so posts about them are not mistaken for spoilers.
- spoilers: 20-40 short, concrete facts the viewer must not learn yet, covering EVERY unwatched episode: deaths, reveals, twists, who returns or leaves, relationships, outcomes, memorable scenes and set pieces (a celebration, a song, a fight, a visit by a character), and titles of later episodes. Only things after the boundary.`;
  const res = await generate(profileModel, prompt);
  const { names = [], ...p } = JSON.parse(res.response.text());
  return { ...p, terms: [...new Set([...p.terms, ...names])], source };
}

/** Matches you'll watch later: no synopses exist, the spoilers are the result and what happens in it. */
export async function buildMatchProfile(title: string, note?: string): Promise<SpoilerProfile> {
  const prompt = `You protect a sports fan from spoilers for the match "${title}" which they will watch later.${note ? ` Note: ${note}.` : ''}
Return JSON:
- show: the match as fans write it (e.g. "Home FC vs City United").
- boundary: "before watching the match".
- terms: 15-40 words that show a post is about this match: both teams and their short names, nicknames and hashtags, the competition, the stadium, derby names.
- names: players, coaches and referees likely involved, the way fans write them (surnames, nicknames).
- seen_summary: under 40 words: the viewer only knows the fixture and team news before kick-off.
- spoilers: 10-20 kinds of facts the viewer must not learn: the final or current score, who won or lost, goals and scorers, red cards, penalties, injuries during the match, comebacks, highlights, player ratings, post-match reactions and table consequences.`;
  const res = await generate(profileModel, prompt);
  const { names = [], ...p } = JSON.parse(res.response.text());
  return { ...p, terms: [...new Set([...p.terms, ...names])], source: 'model-knowledge' };
}

/** "Where was I?": a recap built only from what the viewer has already watched. */
export async function recap(title: string, boundary: string, seen: string[]): Promise<string> {
  const prompt = `Write a spoiler-free "previously on" recap of "${title}" for a viewer who has watched up to ${boundary}.
Use ONLY the synopses below; never mention anything that happens later, and don't hint at what comes next.
${seen.length ? seen.join('\n') : 'No synopses available: use only what is commonly known about the story up to that point.'}
Format: 4-6 short sentences of plain text, then one line starting with "Last time:" about the last watched episode.`;
  return (await generate(recapModel, prompt)).response.text().trim();
}

/** One thumbnail of an item whose text looked safe: does the picture give something away? */
export async function judgeImage(profile: SpoilerProfile, text: string, jpegBase64: string) {
  const prompt = `A viewer of "${profile.show}" has only seen up to ${profile.boundary}.
They must NOT learn any of these:
${profile.spoilers.map((s) => `- ${s}`).join('\n')}
This is the thumbnail of a feed item titled "${text.replace(/\s+/g, ' ').slice(0, 160)}".
Does the image itself reveal or strongly hint at any of the facts above or another event after the viewer's point (text written in the image, a character who dies or returns, a death, a grave, a result or scoreboard)? Answer spoiler (true/false) and why (max 10 words, no spoiler details).`;
  const res = await generate(imageJudgeModel, [prompt, { type: 'inlineData', inlineData: { mimeType: 'image/jpeg', data: jpegBase64 } }]);
  const v = JSON.parse(res.response.text()) as { spoiler: boolean; why: string };
  const source = (res.response.inferenceSource ?? 'in_cloud') as 'on_device' | 'in_cloud';
  // What left the device, for the "feed sent" counter: the JPEG and the title (base64 is 4/3 of the bytes).
  const sentBytes = source === 'in_cloud' ? Math.round((jpegBase64.length * 3) / 4) + new TextEncoder().encode(text).length : 0;
  return { spoiler: !!v.spoiler, why: v.why, source, sentBytes };
}

export interface JudgeResult {
  verdicts: { key: string; spoiler: boolean; why: string }[];
  source: 'on_device' | 'in_cloud';
}

/** One prompt judges a batch of feed items against one show's profile. */
export async function judge(profile: SpoilerProfile, items: FeedItem[]): Promise<JudgeResult> {
  // System instructions are not forwarded to Chrome's on-device model, so everything is in the prompt.
  const list = items.map((it, i) => `${i}. ${it.text.replace(/\s+/g, ' ').slice(0, 280)}`).join('\n');
  const prompt = `A viewer of "${profile.show}" has only seen up to ${profile.boundary}.
They already know: ${profile.seen_summary}
They must NOT learn any of these:
${profile.spoilers.map((s) => `- ${s}`).join('\n')}

For each feed item below, decide if reading it could reveal or strongly hint at anything after the viewer's point:
- a fact from the list above, or any death, twist, reveal, return, exit, relationship or outcome they don't already know;
- a specific scene, moment or event that is not in what they already know (e.g. "X's goodbye", "the Y scene", "Z's visit") — assume it comes from a later episode;
- a later episode number or title, "finale", "season ending", or a teaser like "that ending" / "THAT reveal".
Not spoilers: content about what they already know or episodes already watched, official trailers, cast or renewal news, reviews with no plot details, and anything not about this story (people or things that only share a name).
Feed items:
${list}

Answer with one verdict per item: i (item number), spoiler (true/false), why (max 10 words, no spoiler details).`;
  const res = await generate(judgeModel, prompt);
  const parsed = JSON.parse(res.response.text()) as { verdicts: { i: number; spoiler: boolean; why: string }[] };
  const byIndex = new Map(parsed.verdicts.map((v) => [v.i, v]));
  return {
    // Missing verdict = treat as spoiler (fail closed: a hidden safe item costs a click, a leak costs the show).
    verdicts: items.map((it, i) => {
      const v = byIndex.get(i);
      return { key: it.key, spoiler: v ? !!v.spoiler : true, why: v?.why ?? 'not judged — hidden to be safe' };
    }),
    source: (res.response.inferenceSource as JudgeResult['source']) ?? 'in_cloud',
  };
}

const identifySchema = {
  type: 'object',
  properties: { show: { type: 'string' }, season: { type: 'integer' }, episode: { type: 'integer' } },
  required: ['show', 'season', 'episode'],
};

/** "What are you watching?": reads one page title. Private (it's your viewing), so on-device first. */
const identifyModel = each((model) => ({
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: {
    createOptions: { expectedInputs: english, expectedOutputs: english },
    promptOptions: { responseConstraint: identifySchema },
  },
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: identifySchema, temperature: 0 },
  },
}));

export async function identify(text: string) {
  const prompt = `This is the title of a web page or video someone has open: "${text.replace(/\s+/g, ' ').slice(0, 200)}"
Which TV series episode is it about? Return JSON: show (the series name only, as fans write it, without season/episode, channel or words like "reaction" or "review"; "" if it is not about an episode of a TV series), season and episode (numbers, 0 if unknown).`;
  const res = await generate(identifyModel, prompt);
  const v = JSON.parse(res.response.text()) as { show: string; season: number; episode: number };
  return { ...v, source: (res.response.inferenceSource ?? 'in_cloud') as 'on_device' | 'in_cloud' };
}

/** Status only (no inference): does this browser have the on-device model (optionally with image input)? */
export async function onDeviceStatus(withImage = false): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'no-api';
  try {
    const expectedInputs = withImage ? [...english, { type: 'image' }] : english;
    return await LM.availability({ expectedInputs, expectedOutputs: english });
  } catch {
    return 'unavailable';
  }
}

/** Must be called from a user gesture: starts the ~4 GB Gemini Nano download if needed. */
export function enableOnDevice(onProgress: (p: number) => void) {
  return judgeModel[0].initializeDeviceModel(onProgress);
}
