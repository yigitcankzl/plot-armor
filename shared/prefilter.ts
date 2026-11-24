// Local, model-free step: is this feed item about a shielded show at all?
// Unrelated items (most of any feed) are cleared instantly; only related ones reach the model.

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function compileTerms(terms: string[]): RegExp | null {
  // Fans drop the article: "Last of Us Season 2". Only for longer titles; "Bear" alone would match anything.
  terms = terms.flatMap((t) => (/^the \S+ \S/i.test(t.trim()) ? [t, t.trim().slice(4)] : [t]));
  // "Hollow Tide" also matches "HollowTide" (subreddits, hashtags, channel names)
  const all = terms.flatMap((t) => (/\s/.test(t.trim()) ? [t, t.replace(/\s+/g, '')] : [t]));
  const clean = [...new Set(all.map((t) => norm(t).trim()).filter((t) => t.length >= 3))];
  if (!clean.length) return null;
  const esc = clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // ponytail: word-boundary regex; tokenizer-aware matching if non-Latin scripts matter
  // Long, distinctive terms may also start a longer word: r/SeveranceAppleTVPlus, #SeveranceFinale.
  const long = esc.filter((t) => t.length >= 8);
  const tail = long.length ? `|(${long.join('|')})` : '';
  return new RegExp(`(^|[^\\p{L}\\p{N}])((${esc.join('|')})(?=$|[^\\p{L}\\p{N}])${tail})`, 'u');
}

export function mentions(re: RegExp | null, text: string): boolean {
  return !!re && re.test(norm(text));
}

// Self-check: node --experimental-strip-types shared/prefilter.ts
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('prefilter.ts')) {
  const re = compileTerms(['Severance', 'Mark Scout', 'Helly', 'Lumon', 'MDR', 'a']);
  const ok = (t: string, want: boolean) => {
    if (mentions(re, t) !== want) throw new Error(`prefilter failed on: ${t}`);
  };
  ok("Helly's big moment in episode 7 😳", true);
  ok('LUMON industries explained', true);
  ok('Hellyeah band live 2024', false); // no partial-word hits
  ok('Best pasta recipe', false);
  ok('Sévérance fan theory', true); // accents folded
  ok('r/MarkScout memes', true); // multi-word term without spaces
  ok('r/SeveranceAppleTVPlus', true); // long term at the start of a longer word
  ok('Lumonade stand', false); // short terms still need a word boundary
  const the = compileTerms(['The Last of Us', 'The Bear']);
  if (!mentions(the, 'Last of us season 1-2 Recap')) throw new Error('dropped article');
  if (mentions(the, 'Polar bear documentary')) throw new Error('one-word title after The');
  console.log('prefilter ok');
}
