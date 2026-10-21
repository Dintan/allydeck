import { HltbData } from '../../types';

// In-memory cache for HLTB lookups during active session
const hltbSessionCache = new Map<string, HltbData | null>();

export function cleanHltbQuery(query: string): string {
  return query
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[™®©]/g, '')
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function setHltbSessionCache(title: string, data: HltbData | null): void {
  const cleanTitle = cleanHltbQuery(title);
  if (cleanTitle) {
    hltbSessionCache.set(cleanTitle.toLowerCase(), data);
  }
}

/**
 * Queries the local backend HLTB provider to retrieve completion hours
 * for Main Story, Main + Extra, and Completionist (100%).
 */
export async function fetchGameHltb(title: string, force = false): Promise<HltbData | null> {
  const cleanTitle = cleanHltbQuery(title);
  if (!cleanTitle) return null;

  const cacheKey = cleanTitle.toLowerCase();
  if (!force && hltbSessionCache.has(cacheKey)) {
    return hltbSessionCache.get(cacheKey) || null;
  }

  try {
    const res = await fetch('/api/metadata/hltb', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: cleanTitle }),
    });

    if (!res.ok) {
      hltbSessionCache.set(cacheKey, null);
      return null;
    }

    const data = await res.json();
    if (data.success && data.hltb) {
      const hltb: HltbData = {
        main: Number(data.hltb.main || 0),
        extra: Number(data.hltb.extra || 0),
        completionist: Number(data.hltb.completionist || 0),
        hltbId: data.hltb.hltbId,
        gameName: data.hltb.gameName,
      };
      hltbSessionCache.set(cacheKey, hltb);
      return hltb;
    }

    hltbSessionCache.set(cacheKey, null);
    return null;
  } catch (err) {
    console.warn('[HLTB Service] Failed to fetch:', err);
    return null;
  }
}

/**
 * Searches HowLongToBeat with an arbitrary search string and returns candidate matches.
 */
export async function searchHltbCandidates(query: string): Promise<HltbData[]> {
  const cleanQuery = cleanHltbQuery(query);
  if (!cleanQuery) return [];

  try {
    const res = await fetch('/api/metadata/hltb', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: cleanQuery, candidates: true }),
    });

    if (!res.ok) return [];

    const data = await res.json();
    if (data.success && Array.isArray(data.candidates)) {
      return data.candidates.map((c: any) => ({
        main: Number(c.main || 0),
        extra: Number(c.extra || 0),
        completionist: Number(c.completionist || 0),
        hltbId: c.hltbId,
        gameName: c.gameName,
      }));
    }
    return [];
  } catch (err) {
    console.warn('[HLTB Service] Candidate search failed:', err);
    return [];
  }
}
