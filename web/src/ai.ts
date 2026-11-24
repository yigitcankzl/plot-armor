// All model calls go through Firebase AI Logic (firebase/ai). Nothing calls a model API directly.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel, type HybridParams, type Part } from 'firebase/ai';
import { closest } from '../../shared/retrieve';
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

// Gemini Nano can run away (a free string or array that never ends), and the SDK doesn't fall back to the cloud when it
// fails: its answers get length limits, and every on-device prompt a fresh time limit.
const nano = (responseConstraint: object, ms: number) => ({
  responseConstraint,
  get signal() { return AbortSignal.timeout(ms); }, // passed through to LanguageModel.prompt()
});
const shortText = { type: 'string', maxLength: 90 };

const judgeSchema = (limits = false) => ({
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      ...(limits ? { maxItems: 12 } : {}),
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, spoiler: { type: 'boolean' }, why: limits ? shortText : { type: 'string' } },
        required: ['i', 'spoiler', 'why'],
      },
    },
  },
  required: ['verdicts'],
});

const profileSchema = {
  type: 'object',
  properties: {
    show: { type: 'string' },
    boundary: { type: 'string' },
    terms: { type: 'array', items: { type: 'string' } },
    names: { type: 'array', items: { type: 'string' } },
    seen_summary: { type: 'string' },
    spoilers: { type: 'array', items: { type: 'string' } },
    known: { type: 'array', items: { type: 'string' } },
  },
  required: ['show', 'boundary', 'terms', 'names', 'seen_summary', 'spoilers', 'known'],
};

/** High-volume, private: runs on Gemini Nano when Chrome has it, otherwise falls back to the cloud. */
const judgeIn = (mode: InferenceMode) => each((model) => ({
  mode,
  onDeviceParams: {
    createOptions: { expectedInputs: english, expectedOutputs: english },
    promptOptions: nano(judgeSchema(true), 25_000),
  },
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: judgeSchema(), temperature: 0 },
  },
}));
const judgeModel = judgeIn(InferenceMode.PREFER_ON_DEVICE);
/** Only for posts the on-device model isn't sure about, and only with the viewer's consent. */
const referee = judgeIn(InferenceMode.ONLY_IN_CLOUD);

/** On-device second looks at one post. */
const lookModel = (properties: Record<string, object>) => getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: {
    createOptions: { expectedInputs: english, expectedOutputs: english },
    promptOptions: nano({ type: 'object', properties, required: Object.keys(properties) }, 10_000),
  },
});
// Reasoned: balanced, for viewers without cloud checks. Strict: suspicious and fast, when the cloud can overrule it.
const reasonedLook = lookModel({ why: shortText, spoiler: { type: 'boolean' } });
const strictLook = lookModel({ spoiler: { type: 'boolean' } });
// Grounded: shown the synopsis sentences closest to the post, says which side of the viewer's line it belongs to.
const groundedLook = lookModel({ why: shortText, kind: { type: 'string', enum: ['seen', 'later', 'none'] } });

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
    promptOptions: nano(imageSchema, 20_000),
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
/** Asks model i; in the cloud, when it's slow, also asks the next one and takes whichever answers first. */
async function hedged(models: GenerativeModel[], i: number, prompt: string | (string | Part)[], timeout: number, hedge: boolean) {
  const main = models[i].generateContent(prompt, { timeout });
  if (!hedge || i >= models.length - 1) return main;
  const slow = Symbol();
  const early = await Promise.race([main, new Promise<typeof slow>((ok) => setTimeout(() => ok(slow), HEDGE_MS))]);
  if (early !== slow) return early;
  return Promise.any([main, models[i + 1].generateContent(prompt, { timeout })]).catch((e: AggregateError) => { throw e.errors[0]; });
}

const HEDGE_MS = 8_000;
const GIVE_UP_MS = 75_000; // the extension waits 90 s

/**
 * Free tier: 429 at 15 requests/min or 500/day per model, 500/503 "high demand" or no answer at all under load.
 * Try the other model, then wait. Hedging is for cloud calls only: a busy on-device model must not be asked twice.
 */
async function generate(models: GenerativeModel[], prompt: string | (string | Part)[], hedge = true, timeout = 45_000) {
  const t0 = performance.now();
  let i = first;
  for (let attempt = 0; ; attempt++) {
    try {
      return await hedged(models, i, prompt, timeout, hedge);
    } catch (e) {
      const msg = String((e as Error)?.message);
      const limited = /\[429 /.test(msg);
      const daily = limited && /PerDay/.test(msg);
      const busy = limited || /\[50[03] |high demand|Deadline expired|Timeout has expired|aborted/i.test(msg);
      if (!busy || attempt >= 5 || performance.now() - t0 > GIVE_UP_MS) throw e;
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
- spoilers: 20-40 short, concrete facts the viewer must not learn yet, covering EVERY unwatched episode: deaths, reveals, twists, who returns or leaves, relationships, outcomes, memorable scenes and set pieces (a celebration, a song, a fight, a visit by a character), and titles of later episodes. Only things after the boundary.
- known: 20-30 short facts the viewer already knows, covering EVERY watched episode of every season: deaths, reveals and true identities, relationships, season finales and memorable scenes, the way fans post about them. Only things up to the boundary; none of them may repeat a spoiler.`;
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
  const image: Part = { type: 'inlineData', inlineData: { mimeType: 'image/jpeg', data: jpegBase64 } };
  const res = await generate(imageJudgeModel, [prompt, image], (await onDeviceStatus(true)) !== 'available');
  const v = JSON.parse(res.response.text()) as { spoiler: boolean; why: string };
  const source = (res.response.inferenceSource ?? 'in_cloud') as 'on_device' | 'in_cloud';
  // What left the device, for the "feed sent" counter: the JPEG and the title (base64 is 4/3 of the bytes).
  const sentBytes = source === 'in_cloud' ? Math.round((jpegBase64.length * 3) / 4) + new TextEncoder().encode(text).length : 0;
  return { spoiler: !!v.spoiler, why: v.why, source, sentBytes };
}

type JudgeSource = 'on_device' | 'in_cloud' | 'unsure' | 'busy' | 'recorded';
export interface JudgeResult {
  verdicts: { key: string; spoiler: boolean; why: string; source: JudgeSource }[];
  source: 'on_device' | 'in_cloud';
}

// System instructions are not forwarded to Chrome's on-device model, so everything is in the prompt.
const bullets = (a: string[] = []) => a.map((s) => `- ${s}`).join('\n');
const oneLine = (it: FeedItem) => it.text.replace(/\s+/g, ' ').slice(0, 280);

const batchPrompt = (profile: SpoilerProfile, items: FeedItem[]) => `A viewer of "${profile.show}" has only seen up to ${profile.boundary}.
They already know: ${profile.seen_summary}
${profile.known?.length ? `Also already seen, so never a spoiler:\n${bullets(profile.known)}\n` : ''}They must NOT learn any of these:
${bullets(profile.spoilers)}

For each feed item below, decide if reading it could reveal or strongly hint at anything after the viewer's point:
- a fact from the list above, or any death, twist, reveal, return, exit, relationship or outcome they don't already know;
- a specific scene, moment or event that is not in what they already know (e.g. "X's goodbye", "the Y scene", "Z's visit") — assume it comes from a later episode;
- a later episode number or title, "finale", "season ending", or a teaser like "that ending" / "THAT reveal".
Not spoilers: content about what they already know or episodes already watched, official trailers, cast or renewal news, reviews with no plot details, and anything not about this story (people or things that only share a name).
Feed items:
${items.map((it, i) => `${i}. ${oneLine(it)}`).join('\n')}

Answer with one verdict per item: i (item number), spoiler (true/false), why (max 10 words, no spoiler details).`;

const onePrompt = (profile: SpoilerProfile, item: FeedItem, strict: boolean) => `A viewer of "${profile.show}" has watched up to ${profile.boundary} and wants no spoilers for anything after it.

What they have seen:
${profile.seen_summary}
${strict ? '' : bullets(profile.known)}

What happens later (they must not learn this):
${bullets(profile.spoilers)}

Post: "${oneLine(item)}"

${strict ? 'Answer spoiler:' : `Step 1 (why): in at most 12 words, say what the post refers to: something seen, something later, or not a plot event at all.
Step 2 (spoiler):`} true if the post states, names or hints at something from later, at an ending or finale, or at an event, scene, death, reveal, reunion or twist that is not among what they have seen. false if it is only about what they have seen, an official trailer or teaser, cast or production news, opinions with no plot event, or a different subject.`;

const groundedPrompt = (profile: SpoilerProfile, item: FeedItem, at: { season: number; episode: number }) => {
  const near = closest(item.text, profile.show, profile.synopses!, at.season, at.episode);
  return `A viewer of "${profile.show}" has watched up to season ${at.season}, episode ${at.episode}. Decide which episodes a post is about.

Closest moments in episodes they HAVE SEEN:
${bullets(near.seen) || '- (nothing matches)'}

Closest moments in LATER episodes they have NOT seen:
${bullets(near.later) || '- (nothing matches)'}

Post: "${oneLine(item)}"

why: at most 12 words, which moment above the post is about, or "no plot event".
kind: "seen" if the post fits a seen moment, "later" if it fits a later moment or is about an ending, finale or event that fits no seen moment, "none" if it has no plot event (trailer, cast, news, opinions, music) or is about something else.`;
};

/** One prompt for the whole batch; an item the model skipped has no verdict. */
async function ask(models: GenerativeModel[], profile: SpoilerProfile, items: FeedItem[], hedge: boolean) {
  const res = await generate(models, batchPrompt(profile, items), hedge);
  const parsed = JSON.parse(res.response.text()) as { verdicts: { i: number; spoiler: boolean; why: string }[] };
  const byIndex = new Map(parsed.verdicts.map((v) => [v.i, v]));
  return {
    verdicts: items.map((_, i) => byIndex.get(i)),
    source: (res.response.inferenceSource ?? 'in_cloud') as 'on_device' | 'in_cloud',
  };
}

// Missing verdict = treat as spoiler (fail closed: a hidden safe item costs a click, a leak costs the show).
const closed = (v: { spoiler: boolean; why: string } | undefined) =>
  v ? { spoiler: !!v.spoiler, why: v.why } : { spoiler: true, why: 'not judged — hidden to be safe' };

const DEVICE_BUDGET_MS = 55_000; // the extension waits 90 s for a batch; the rest is for the cloud's answer

/**
 * Cloud only (no on-device model): one prompt, one answer.
 * On-device: Gemini Nano reads the batch, then looks again, one by one. A post is shown only when every look says safe:
 * strict (with cloud checks), reasoned, and grounded in the closest synopsis sentences. A spoiler verdict must also hold
 * against those sentences when the cloud could overrule it. One rule, measured on Nano v3 and Gemma 4 for built-in AI.
 * When answers differ (or Nano fails) it isn't sure: with consent the cloud decides that post, without it the post stays hidden.
 */
export async function judge(profile: SpoilerProfile, items: FeedItem[], allowCloud = false, at?: { season: number; episode: number }): Promise<JudgeResult> {
  const until = performance.now() + DEVICE_BUDGET_MS;
  const local = (await onDeviceStatus()) === 'available';
  let pass: Awaited<ReturnType<typeof ask>> | null = null;
  try {
    pass = await ask(judgeModel, profile, items, !local);
  } catch (e) {
    if (!local) throw e;
    console.warn('[Plot Armor] on-device check failed', e);
  }
  if (pass?.source === 'in_cloud') {
    return { verdicts: items.map((it, i) => ({ key: it.key, ...closed(pass.verdicts[i]), source: 'in_cloud' })), source: 'in_cloud' };
  }
  const grounded = at && profile.synopses?.length ? at : null; // no synopses for matches and model-knowledge profiles
  // Each look answers "spoiler?"; a failed or late one counts as yes, so the post ends up unsure, not shown.
  const look = (model: GenerativeModel, prompt: string, spoiler: (v: any) => boolean) =>
    performance.now() > until
      ? Promise.resolve(true)
      : model.generateContent(prompt).then((r) => spoiler(JSON.parse(r.response.text())), () => true);
  const reasoned = (it: FeedItem) => look(reasonedLook, onePrompt(profile, it, false), (v) => !!v.spoiler);
  const strict = (it: FeedItem) => look(strictLook, onePrompt(profile, it, true), (v) => !!v.spoiler);
  const closer = (it: FeedItem) => look(groundedLook, groundedPrompt(profile, it, grounded!), (v) => v.kind === 'later');

  const verdicts: JudgeResult['verdicts'] = [];
  for (const [i, it] of items.entries()) {
    const first = pass?.verdicts[i];
    if (first?.spoiler) {
      // Without cloud checks nothing could overrule it, so the batch verdict stands.
      const agreed = !allowCloud || !grounded || (await closer(it));
      verdicts.push({ key: it.key, spoiler: true, why: first.why, source: agreed ? 'on_device' : 'unsure' });
      continue;
    }
    const suspicious =
      !first || (allowCloud && (await strict(it))) || (await reasoned(it)) || (!!grounded && (await closer(it)));
    verdicts.push(suspicious
      ? { key: it.key, spoiler: true, why: 'not sure — hidden to be safe', source: 'unsure' }
      : { key: it.key, spoiler: false, why: first!.why, source: 'on_device' });
  }
  const open = verdicts.flatMap((v, i) => (v.source === 'unsure' ? [i] : []));
  if (allowCloud && open.length) {
    try {
      const r = await ask(referee, profile, open.map((i) => items[i]), true);
      open.forEach((i, k) => (verdicts[i] = { key: items[i].key, ...closed(r.verdicts[k]), source: 'in_cloud' }));
    } catch (e) {
      console.warn('[Plot Armor] cloud second opinion failed, unsure posts stay hidden', e);
    }
  }
  return { verdicts, source: 'on_device' };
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
    promptOptions: nano(identifySchema, 20_000),
  },
  inCloudParams: {
    model,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: identifySchema, temperature: 0 },
  },
}));

export async function identify(text: string) {
  const prompt = `This is the title of a web page or video someone has open: "${text.replace(/\s+/g, ' ').slice(0, 200)}"
Which TV series episode is it about? Return JSON: show (the series name only, as fans write it, without season/episode, channel or words like "reaction" or "review"; "" if it is not about an episode of a TV series), season and episode (numbers, 0 if unknown).`;
  const res = await generate(identifyModel, prompt, (await onDeviceStatus()) !== 'available');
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
