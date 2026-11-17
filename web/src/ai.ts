// All model calls go through Firebase AI Logic (firebase/ai). Nothing calls a model API directly.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel } from 'firebase/ai';
import type { FeedItem, SpoilerProfile } from '../../shared/types';

declare const __FIREBASE_CONFIG__: Record<string, string>;
declare const __RECAPTCHA_SITE_KEY__: string;
declare const __APPCHECK_DEBUG_TOKEN__: string;

// ponytail: model names are constants; move to Remote Config when we need to switch without a redeploy
const CLOUD_JUDGE_MODEL = 'gemini-3.5-flash-lite';
const CLOUD_PROFILE_MODEL = 'gemini-3.5-flash-lite';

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
export const judgeModel: GenerativeModel = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: {
    createOptions: { expectedInputs: english, expectedOutputs: english },
    promptOptions: { responseConstraint: judgeSchema },
  },
  inCloudParams: {
    model: CLOUD_JUDGE_MODEL,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: judgeSchema, temperature: 0 },
  },
});

/** Rare, needs world knowledge + long context: always the cloud. Called once per show/progress. */
const profileModel = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_IN_CLOUD,
  inCloudParams: {
    model: CLOUD_PROFILE_MODEL,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: profileSchema, temperature: 0.2 },
  },
});

/** The free tier answers 500/503 under load ("high demand", "deadline expired"); a short retry usually works. */
async function generate(model: GenerativeModel, prompt: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await model.generateContent(prompt);
    } catch (e) {
      const msg = String((e as Error)?.message);
      const transient = /\[50[03] |high demand|Deadline expired|\[429 /.test(msg);
      if (!transient || attempt >= 3) throw e;
      // 429 on the free tier (15 requests/min/model) says how long to wait.
      const hinted = Number(msg.match(/retry in ([\d.]+)s/)?.[1]);
      await new Promise((ok) => setTimeout(ok, hinted ? Math.min(hinted, 35) * 1000 : 1500 * 2 ** attempt));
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
- seen_summary: under 80 words, what the viewer already knows.
- spoilers: 20-40 short, concrete facts the viewer must not learn yet, covering EVERY unwatched episode: deaths, reveals, twists, who returns or leaves, relationships, outcomes, memorable scenes and set pieces (a celebration, a song, a fight, a visit by a character), and titles of later episodes. Only things after the boundary.`;
  const res = await generate(profileModel, prompt);
  const { names = [], ...p } = JSON.parse(res.response.text());
  return { ...p, terms: [...new Set([...p.terms, ...names])], source };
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

/** Status only (no inference): does this browser have the on-device model? */
export async function onDeviceStatus(): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'no-api';
  try {
    return await LM.availability({ expectedInputs: english, expectedOutputs: english });
  } catch {
    return 'unavailable';
  }
}

/** Must be called from a user gesture: starts the ~4 GB Gemini Nano download if needed. */
export function enableOnDevice(onProgress: (p: number) => void) {
  return judgeModel.initializeDeviceModel(onProgress);
}
