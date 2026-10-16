const SEQUEL_TOKENS = new Set([
  '2', '3', '4', '5', '6', '7', '8', '9',
  'ii', 'iii', 'iv', 'v', 'vi', 'vii',
  'hd', 'goty', 'definitive', 'remake', 'remastered',
  'enhanced', 'edition', 'dlc', 'complete', 'collection',
]);

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[_®™©]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Matching aliases (normalized). */
export function queryAliases(query: string): string[] {
  const n = normalizeTitle(query);
  if (!n) return [];
  const aliases = [n];
  if (/\s(1|one|i)$/.test(n)) {
    aliases.push(n.replace(/\s(1|one|i)$/, '').trim());
  }
  return [...new Set(aliases.filter(Boolean))];
}

/**
 * Steam/SGDB search terms to run so originals + sequels all appear.
 * e.g. "Watch Dogs 1" → ["Watch Dogs 1", "Watch Dogs"]
 */
export function searchQueryVariants(query: string): string[] {
  const raw = query.trim();
  if (!raw) return [];
  const variants = [raw];
  const n = normalizeTitle(raw);

  if (/\s(1|one|i)$/i.test(n)) {
    variants.push(raw.replace(/\s*(1|one|i)\s*$/i, '').trim());
  }
  // Also try without trailing sequel so "Blasphemous 2" still finds Blasphemous in the list
  const base = n.replace(/\s+(\d+|ii|iii|iv|v|vi|vii|one)$/i, '').trim();
  if (base && base !== n) {
    variants.push(base);
  }

  // Preserve readable casing from original where possible
  return [...new Set(variants.map((v) => v.trim()).filter(Boolean))];
}

function scoreSingle(q: string, c: string): number {
  if (!q || !c) return 0;
  if (q === c) return 1000;

  const qTokens = q.split(' ').filter(Boolean);
  const cTokens = c.split(' ').filter(Boolean);
  const qSet = new Set(qTokens);
  const cSet = new Set(cTokens);

  const qHasSequel = qTokens.some((t) => SEQUEL_TOKENS.has(t) || /^\d+$/.test(t));
  const cHasSequel = cTokens.some((t) => SEQUEL_TOKENS.has(t) || /^\d+$/.test(t));

  // Strongly prefer the unnumbered original when the user asked for "1" / base game
  if (!qHasSequel && cHasSequel) {
    // continue with heavy penalty below
  }

  if (c.startsWith(`${q} `)) {
    const extra = c.slice(q.length).trim().split(' ').filter(Boolean);
    if (extra.some((t) => SEQUEL_TOKENS.has(t) || /^\d+$/.test(t))) {
      return 40;
    }
    return Math.max(0, 600 - extra.length * 80);
  }

  // "watch dogs 1" vs "watch dogs" — excellent base-game match
  if (q.startsWith(`${c} `)) {
    const extra = q.slice(c.length).trim().split(' ').filter(Boolean);
    if (extra.length === 1 && (extra[0] === '1' || extra[0] === 'one' || extra[0] === 'i')) {
      return cHasSequel ? 50 : 950;
    }
    return cHasSequel ? 80 : 700;
  }

  let overlap = 0;
  for (const t of qTokens) {
    if (cSet.has(t)) overlap += 1;
  }
  // Count "1" in query as satisfied by an unnumbered candidate
  const softMissing = qTokens.filter((t) => {
    if (cSet.has(t)) return false;
    if ((t === '1' || t === 'one' || t === 'i') && !cHasSequel) return false;
    return true;
  }).length;

  const extra = cTokens.filter((t) => !qSet.has(t) && !(t === '1' && qHasSequel)).length;
  let sequelPenalty = 0;
  for (const t of cTokens) {
    if ((SEQUEL_TOKENS.has(t) || /^\d+$/.test(t)) && !qSet.has(t)) {
      sequelPenalty += 400;
    }
  }
  // User typed a sequel number that candidate lacks
  for (const t of qTokens) {
    if ((SEQUEL_TOKENS.has(t) || (/^\d+$/.test(t) && t !== '1')) && !cSet.has(t)) {
      sequelPenalty += 200;
    }
  }

  return Math.max(0, overlap * 120 - softMissing * 80 - extra * 40 - sequelPenalty);
}

export function scoreTitleMatch(query: string, candidate: string): number {
  const c = normalizeTitle(candidate);
  let best = 0;
  for (const q of queryAliases(query)) {
    best = Math.max(best, scoreSingle(q, c));
  }
  return best;
}

export function pickBestTitleMatch<T>(
  query: string,
  items: T[],
  getName: (item: T) => string,
  minScore = 200,
): T | null {
  if (!items.length) return null;
  let best: T | null = null;
  let bestScore = -1;
  for (const item of items) {
    const score = scoreTitleMatch(query, getName(item) || '');
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  // Accept weaker base-game matches; never return null just to fall back to Steam's popular sequel
  if (bestScore < minScore) {
    return bestScore >= 100 ? best : null;
  }
  return best;
}

export function isCloseTitleMatch(query: string, candidate: string, minScore = 200): boolean {
  return scoreTitleMatch(query, candidate) >= minScore;
}
