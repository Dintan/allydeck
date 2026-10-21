import { scoreTitleMatch, pickBestTitleMatch, searchQueryVariants, isCloseTitleMatch } from './titleMatch';


export interface UnifiedGameMetadata {
  title: string;
  summary?: string;
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  rating?: number;
  ratingDesc?: string;
  genres?: string[];
  coverUrl?: string;
  heroUrl?: string;
  logoUrl?: string;
  sourceProvider?: 'Steam' | 'GOG' | 'Epic' | 'RAWG' | 'PCGamingWiki' | 'TheGamesDB' | 'IGDB' | 'SteamGridDB';
}

export interface MetadataSearchOptions {
  steamGridDbKey?: string;
  rawgKey?: string;
  igdbClientId?: string;
  igdbClientSecret?: string;
  theGamesDbKey?: string;
  developer?: string;
  publisher?: string;
}

function matchesStudioHint(actual?: string, hint?: string): boolean {
  if (!actual || !hint) return false;
  const cleanActual = actual.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanHint = hint.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!cleanActual || !cleanHint || cleanHint === 'unknown' || cleanHint === 'notspecified') return false;
  return cleanActual.includes(cleanHint) || cleanHint.includes(cleanActual);
}

// In-memory token cache for IGDB OAuth
let igdbCachedToken: { token: string; expiresAt: number } | null = null;

async function getIgdbToken(clientId: string, clientSecret: string): Promise<string | null> {
  if (igdbCachedToken && Date.now() < igdbCachedToken.expiresAt) {
    return igdbCachedToken.token;
  }
  try {
    const res = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${clientId}&client_secret=${clientSecret}&grant_type=client_credentials`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (data.access_token) {
      igdbCachedToken = {
        token: data.access_token,
        expiresAt: Date.now() + (data.expires_in - 300) * 1000,
      };
      return data.access_token;
    }
  } catch (err) {
    console.warn('[Metadata] IGDB OAuth error:', err);
  }
  return null;
}

// 1. Steam Store Search
export async function fetchSteamMetadata(title: string): Promise<UnifiedGameMetadata | null> {
  try {
    const variants = searchQueryVariants(title);
    const steamItemsById = new Map<number, any>();

    for (const term of variants.slice(0, 3)) {
      const res = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`);
      if (!res.ok) continue;
      const json: any = await res.json();
      if (!json.items || !Array.isArray(json.items)) continue;
      for (const item of json.items) {
        if (item?.id != null && !steamItemsById.has(item.id)) {
          steamItemsById.set(item.id, item);
        }
      }
    }

    const items = [...steamItemsById.values()];
    if (items.length === 0) return null;

    const ranked = items.sort(
      (a: any, b: any) => scoreTitleMatch(title, b.name || '') - scoreTitleMatch(title, a.name || '')
    );
    const best = pickBestTitleMatch(title, ranked, (item: any) => item.name || '', 180);
    if (!best) return null;

    const topAppId = best.id;
    const detailsRes = await fetch(`https://store.steampowered.com/api/appdetails?appids=${topAppId}&l=english`);
    if (!detailsRes.ok) return null;

    const detailsJson: any = await detailsRes.json();
    const d = detailsJson[topAppId]?.data;
    if (!d) return null;

    const cleanSummary = (d.short_description || d.about_the_game || '')
      .replace(/<[^>]*>?/gm, '')
      .trim();

    const dev = Array.isArray(d.developers) ? d.developers.filter(Boolean).join(', ') : (d.developers || '');
    const pub = Array.isArray(d.publishers) ? d.publishers.filter(Boolean).join(', ') : (d.publishers || '');

    return {
      title: d.name || best.name || title,
      summary: cleanSummary,
      developer: dev,
      publisher: pub || dev,
      releaseDate: d.release_date?.date || '',
      rating: d.metacritic?.score || undefined,
      ratingDesc: d.metacritic?.score ? 'Metacritic' : undefined,
      genres: Array.isArray(d.genres) ? d.genres.map((g: any) => g.description) : [],
      coverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_600x900_2x.jpg`,
      heroUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_hero.jpg`,
      logoUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/logo.png`,
      sourceProvider: 'Steam',
    };
  } catch (err) {
    console.warn('[Metadata] Steam fetch error:', err);
    return null;
  }
}

// 2. GOG Store Catalog Search (Free Public API, no key required)
export async function fetchGogMetadata(title: string): Promise<UnifiedGameMetadata | null> {
  try {
    const variants = searchQueryVariants(title);
    for (const term of variants.slice(0, 3)) {
      const url = `https://catalog.gog.com/v1/catalog?query=${encodeURIComponent(term)}&limit=4`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const json: any = await res.json();
      const products = json?.products;
      if (!products || !Array.isArray(products) || products.length === 0) continue;

      const best = pickBestTitleMatch(title, products, (p: any) => p.title || '', 180);
      const p = best || products[0];
      if (!p) continue;

      let summaryText: string | undefined;
      if (p.id) {
        try {
          const descRes = await fetch(`https://api.gog.com/products/${p.id}?expand=description`);
          if (descRes.ok) {
            const descJson: any = await descRes.json();
            const rawLead = (descJson.description?.lead || '').replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
            const rawFull = (descJson.description?.full || '').replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
            const clean = (rawLead && rawLead.length > 40) ? rawLead : rawFull;
            if (clean) {
              summaryText = clean.length > 800 ? clean.slice(0, 800).trim() + '...' : clean;
            }
          }
        } catch {}
      }

      const dev = Array.isArray(p.developers) ? p.developers.filter(Boolean).join(', ') : '';
      const pub = Array.isArray(p.publishers) ? p.publishers.filter(Boolean).join(', ') : '';
      const genres = Array.isArray(p.genres) ? p.genres.map((g: any) => g.name || g.slug || g).filter(Boolean) : [];

      const heroUrl = p.galaxyBackgroundImage || (p.screenshots?.[0] ? p.screenshots[0].replace('{formatter}', '1920') : undefined);

      return {
        title: p.title || title,
        summary: summaryText,
        developer: dev,
        publisher: pub || dev,
        releaseDate: p.releaseDate ? p.releaseDate.replace(/\./g, '-') : '',
        rating: p.reviewsRating ? Math.round(p.reviewsRating * 2) : undefined,
        ratingDesc: p.reviewsRating ? 'GOG Rating' : undefined,
        genres: genres,
        coverUrl: p.coverVertical || undefined,
        heroUrl: heroUrl,
        logoUrl: p.logo || undefined,
        sourceProvider: 'GOG',
      };
    }
  } catch (err) {
    console.warn('[Metadata] GOG fetch error:', err);
  }
  return null;
}

// 3. Epic Games Store Product Search (Free Public CDN API, no key required)
export async function fetchEpicMetadata(title: string): Promise<UnifiedGameMetadata | null> {
  try {
    const variants = searchQueryVariants(title);
    const triedSlugs = new Set<string>();
    for (const term of variants.slice(0, 3)) {
      const s1 = term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const s2 = term.split(':')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const s3 = s1.replace(/-5$/, '-v').replace(/-4$/, '-iv').replace(/-3$/, '-iii').replace(/-2$/, '-ii');
      const s4 = s1.replace(/^(the-)/, '');
      for (const slug of [s1, s2, s3, s4]) {
        if (!slug || triedSlugs.has(slug)) continue;
        triedSlugs.add(slug);
        const url = `https://store-content-ipv4.ak.epicgames.com/api/en-US/content/products/${encodeURIComponent(slug)}`;
        const res = await fetch(url);
        if (!res.ok) continue;
        const json: any = await res.json();
        const page = json.pages?.[0]?.data;
        if (!page) continue;

        const about = page.about;
        const hero = page.hero;
        const meta = page.meta;
        const cleanSummary = (about?.shortDescription || about?.description || '')
          .replace(/<[^>]*>?/gm, '')
          .replace(/^#+\s+/gm, '')
          .trim();

        const dev = about?.developerAttribution || '';
        const pub = about?.publisherAttribution || '';
        const releaseDate = meta?.releaseDate ? String(meta.releaseDate).split('T')[0] : undefined;
        const genres = Array.isArray(meta?.tags) ? meta.tags.filter((t: any) => typeof t === 'string') : undefined;

        return {
          title: about?.title || title,
          summary: cleanSummary || undefined,
          developer: dev,
          publisher: pub || dev,
          releaseDate,
          genres,
          coverUrl: hero?.portraitBackgroundImageUrl || undefined,
          heroUrl: hero?.backgroundImageUrl || undefined,
          logoUrl: hero?.logoImage?.src || undefined,
          sourceProvider: 'Epic',
        };
      }
    }
  } catch (err) {
    console.warn('[Metadata] Epic fetch error:', err);
  }
  return null;
}

// 4. RAWG Video Games Database
export async function fetchRawgMetadata(title: string, rawgKey?: string): Promise<UnifiedGameMetadata | null> {
  if (!rawgKey) return null;

  try {
    const res = await fetch(`https://api.rawg.io/api/games?key=${encodeURIComponent(rawgKey)}&search=${encodeURIComponent(title)}&page_size=5`);
    if (!res.ok) return null;
    const json: any = await res.json();
    if (!json.results || !Array.isArray(json.results) || json.results.length === 0) return null;

    const best = pickBestTitleMatch(title, json.results, (g: any) => g.name || '', 180);
    const game = best || json.results[0];
    if (!game) return null;

    const detailRes = await fetch(`https://api.rawg.io/api/games/${game.id}?key=${encodeURIComponent(rawgKey)}`);
    if (!detailRes.ok) {
      return {
        title: game.name || title,
        summary: game.description_raw || undefined,
        releaseDate: game.released || undefined,
        rating: game.metacritic || (game.rating ? Math.round(game.rating * 20) : undefined),
        ratingDesc: game.metacritic ? 'Metacritic' : 'RAWG Score',
        genres: Array.isArray(game.genres) ? game.genres.map((g: any) => g.name) : [],
        coverUrl: game.background_image || undefined,
        heroUrl: game.background_image || undefined,
        sourceProvider: 'RAWG',
      };
    }

    const d: any = await detailRes.json();
    const cleanSummary = (d.description_raw || d.description || '')
      .replace(/<[^>]*>?/gm, '')
      .trim();

    return {
      title: d.name || game.name || title,
      summary: cleanSummary || undefined,
      developer: d.developers?.[0]?.name || '',
      publisher: d.publishers?.[0]?.name || d.developers?.[0]?.name || '',
      releaseDate: d.released || '',
      rating: d.metacritic || (d.rating ? Math.round(d.rating * 20) : undefined),
      ratingDesc: d.metacritic ? 'Metacritic' : 'RAWG Score',
      genres: Array.isArray(d.genres) ? d.genres.map((g: any) => g.name) : [],
      coverUrl: d.background_image || undefined,
      heroUrl: d.background_image_additional || d.background_image || undefined,
      sourceProvider: 'RAWG',
    };
  } catch (err) {
    console.warn('[Metadata] RAWG fetch error:', err);
    return null;
  }
}

// 5. IGDB (Twitch API)
export async function fetchIgdbMetadata(
  title: string,
  clientId: string,
  clientSecret: string
): Promise<UnifiedGameMetadata | null> {
  const token = await getIgdbToken(clientId, clientSecret);
  if (!token) return null;

  try {
    const cleanTitle = title.replace(/['":()]/g, '').trim();
    const body = `search "${cleanTitle}"; fields name, summary, storyline, first_release_date, total_rating, genres.name, involved_companies.company.name, involved_companies.developer, involved_companies.publisher, cover.url; limit 5;`;

    const res = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        'Authorization': `Bearer ${token}`,
      },
      body,
    });
    if (!res.ok) return null;

    const games: any = await res.json();
    if (!Array.isArray(games) || games.length === 0) return null;

    const best = pickBestTitleMatch(title, games, (g: any) => g.name || '', 180);
    const game = best || games[0];
    if (!game) return null;

    let devCompany = '';
    let pubCompany = '';
    if (Array.isArray(game.involved_companies)) {
      for (const inv of game.involved_companies) {
        if (inv.developer && inv.company?.name && !devCompany) devCompany = inv.company.name;
        if (inv.publisher && inv.company?.name && !pubCompany) pubCompany = inv.company.name;
      }
    }

    const releaseDate = game.first_release_date
      ? new Date(game.first_release_date * 1000).toISOString().split('T')[0]
      : '';
    const genres = Array.isArray(game.genres) ? game.genres.map((g: any) => g.name) : [];
    let coverUrl = game.cover?.url;
    if (coverUrl) {
      coverUrl = coverUrl.replace(/^\/\//, 'https://').replace('/t_thumb/', '/t_cover_big_2x/');
    }

    return {
      title: game.name || title,
      summary: (game.summary || game.storyline || '').trim(),
      developer: devCompany || '',
      publisher: pubCompany || devCompany || '',
      releaseDate: releaseDate,
      rating: game.total_rating ? Math.round(game.total_rating) : undefined,
      ratingDesc: 'IGDB Rating',
      genres: genres,
      coverUrl: coverUrl,
      sourceProvider: 'IGDB',
    };
  } catch (err) {
    console.warn('[Metadata] IGDB fetch error:', err);
    return null;
  }
}

// 6. TheGamesDB (For ROMs, Emulators, Classic/Retro titles)
export async function fetchTheGamesDbMetadata(title: string, apiKey?: string): Promise<UnifiedGameMetadata | null> {
  if (!apiKey) return null;

  try {
    const res = await fetch(`https://api.thegamesdb.net/v1/Games/ByGameName?name=${encodeURIComponent(title)}&apikey=${encodeURIComponent(apiKey)}&fields=overview,genres`);
    if (!res.ok) return null;
    const json: any = await res.json();
    const games = json?.data?.games;
    if (!games || !Array.isArray(games) || games.length === 0) return null;

    const best = pickBestTitleMatch(title, games, (g: any) => g.game_title || '', 180);
    const game = best || games[0];
    if (!game) return null;

    return {
      title: game.game_title || title,
      summary: game.overview ? game.overview.replace(/<[^>]*>?/gm, '').trim() : undefined,
      releaseDate: game.release_date || undefined,
      genres: Array.isArray(game.genres) ? game.genres : [],
      sourceProvider: 'TheGamesDB',
    };
  } catch (err) {
    console.warn('[Metadata] TheGamesDB fetch error:', err);
    return null;
  }
}

// Cascade Multi-Source Resolver: Queries primary and cascades to secondary providers
export async function resolveMultiSourceMetadata(
  title: string,
  options: MetadataSearchOptions = {}
): Promise<UnifiedGameMetadata | null> {
  let result: UnifiedGameMetadata | null = null;

  // 1. Try Steam Store
  const steam = await fetchSteamMetadata(title);
  if (steam) {
    result = steam;
    if (result.summary && result.developer && result.publisher && result.heroUrl && result.logoUrl) {
      return result;
    }
  }

  // 2. Try GOG Store (great for developer, publisher, release date, transparent PNG logos & widescreen heroes)
  if (!result || !result.summary || !result.publisher || !result.developer || !result.logoUrl || !result.heroUrl) {
    const gog = await fetchGogMetadata(title);
    if (gog) {
      if (!result) {
        result = gog;
      } else {
        if (!result.summary && gog.summary) result.summary = gog.summary;
        if (!result.developer && gog.developer) result.developer = gog.developer;
        if (!result.publisher && gog.publisher) result.publisher = gog.publisher;
        if (!result.releaseDate && gog.releaseDate) result.releaseDate = gog.releaseDate;
        if (!result.logoUrl && gog.logoUrl) result.logoUrl = gog.logoUrl;
        if (!result.heroUrl && gog.heroUrl) result.heroUrl = gog.heroUrl;
        if (!result.coverUrl && gog.coverUrl) result.coverUrl = gog.coverUrl;
        if (!result.rating && gog.rating) {
          result.rating = gog.rating;
          result.ratingDesc = gog.ratingDesc;
        }
        if ((!result.genres || result.genres.length === 0) && gog.genres && gog.genres.length > 0) {
          result.genres = gog.genres;
        }
      }
    }
  }

  // 3. Try Epic Games Store (great for high-res heroes, logos, developer, publisher & synopsis)
  if (!result || !result.summary || !result.publisher || !result.logoUrl) {
    const epic = await fetchEpicMetadata(title);
    if (epic) {
      if (!result) {
        result = epic;
      } else {
        if (!result.summary && epic.summary) result.summary = epic.summary;
        if (!result.developer && epic.developer) result.developer = epic.developer;
        if (!result.publisher && epic.publisher) result.publisher = epic.publisher;
        if (!result.releaseDate && epic.releaseDate) result.releaseDate = epic.releaseDate;
        if (!result.logoUrl && epic.logoUrl) result.logoUrl = epic.logoUrl;
        if (!result.heroUrl && epic.heroUrl) result.heroUrl = epic.heroUrl;
        if (!result.coverUrl && epic.coverUrl) result.coverUrl = epic.coverUrl;
        if ((!result.genres || result.genres.length === 0) && epic.genres && epic.genres.length > 0) {
          result.genres = epic.genres;
        }
      }
    }
  }

  // 4. Try RAWG (if user configured RAWG key)
  if ((!result || !result.summary) && options.rawgKey) {
    const rawg = await fetchRawgMetadata(title, options.rawgKey);
    if (rawg) {
      if (!result) {
        result = rawg;
      } else {
        if (!result.summary && rawg.summary) result.summary = rawg.summary;
        if (!result.developer && rawg.developer) result.developer = rawg.developer;
        if (!result.publisher && rawg.publisher) result.publisher = rawg.publisher;
        if (!result.releaseDate && rawg.releaseDate) result.releaseDate = rawg.releaseDate;
        if (!result.rating && rawg.rating) {
          result.rating = rawg.rating;
          result.ratingDesc = rawg.ratingDesc;
        }
        if ((!result.genres || result.genres.length === 0) && rawg.genres) {
          result.genres = rawg.genres;
        }
        if (!result.heroUrl && rawg.heroUrl) result.heroUrl = rawg.heroUrl;
        if (!result.coverUrl && rawg.coverUrl) result.coverUrl = rawg.coverUrl;
      }
    }
  }

  // 5. Try IGDB (if user provided credentials)
  if ((!result || !result.summary) && options.igdbClientId && options.igdbClientSecret) {
    const igdb = await fetchIgdbMetadata(title, options.igdbClientId, options.igdbClientSecret);
    if (igdb) {
      if (!result) {
        result = igdb;
      } else {
        if (!result.summary && igdb.summary) result.summary = igdb.summary;
        if (!result.developer && igdb.developer) result.developer = igdb.developer;
        if (!result.publisher && igdb.publisher) result.publisher = igdb.publisher;
        if (!result.releaseDate && igdb.releaseDate) result.releaseDate = igdb.releaseDate;
        if (!result.rating && igdb.rating) {
          result.rating = igdb.rating;
          result.ratingDesc = igdb.ratingDesc;
        }
        if ((!result.genres || result.genres.length === 0) && igdb.genres) {
          result.genres = igdb.genres;
        }
        if (!result.coverUrl && igdb.coverUrl) result.coverUrl = igdb.coverUrl;
      }
    }
  }

  // 6. Try TheGamesDB (if user provided key)
  if ((!result || !result.summary) && options.theGamesDbKey) {
    const tgdb = await fetchTheGamesDbMetadata(title, options.theGamesDbKey);
    if (tgdb) {
      if (!result) {
        result = tgdb;
      } else {
        if (!result.summary && tgdb.summary) result.summary = tgdb.summary;
        if (!result.releaseDate && tgdb.releaseDate) result.releaseDate = tgdb.releaseDate;
        if (!result.coverUrl && tgdb.coverUrl) result.coverUrl = tgdb.coverUrl;
      }
    }
  }

  // Final fallback: if publisher or developer still missing, cross-fill
  if (result) {
    if (!result.publisher && result.developer) result.publisher = result.developer;
    if (!result.developer && result.publisher) result.developer = result.publisher;
  }

  return result;
}

export interface StoreArtItem {
  id: string | number;
  url: string;
  thumb: string;
  score: number;
  style: string;
  source: string;
  name?: string;
}

export interface MetadataCandidate {
  provider: 'Steam' | 'GOG' | 'Epic' | 'RAWG' | 'IGDB' | 'TheGamesDB';
  title: string;
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  rating?: number;
  ratingDesc?: string;
  genres?: string[];
  summary?: string;
  coverUrl?: string;
  heroUrl?: string;
  logoUrl?: string;
}

export interface StoreArtworkResult {
  metadata: UnifiedGameMetadata | null;
  candidates: MetadataCandidate[];
  covers: StoreArtItem[];
  squareCovers: StoreArtItem[];
  heroes: StoreArtItem[];
  logos: StoreArtItem[];
}

function dedupeArtItems(items: StoreArtItem[]): StoreArtItem[] {
  const seen = new Set<string>();
  const out: StoreArtItem[] = [];
  for (const item of items) {
    if (!item || !item.url) continue;
    const norm = item.url.trim().toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(item);
    }
  }
  return out;
}

/**
 * Searches artwork (covers, heroes, logos) and metadata across Steam, GOG, Epic Games Store,
 * and SteamGridDB in parallel without requiring any mandatory API keys.
 */
export async function searchStoreArtwork(
  title: string,
  options: MetadataSearchOptions = {}
): Promise<StoreArtworkResult> {
  const cleanTitle = (title || '').trim();
  const result: StoreArtworkResult = {
    metadata: null,
    candidates: [],
    covers: [],
    squareCovers: [],
    heroes: [],
    logos: [],
  };
  if (!cleanTitle) return result;

  const baseVariants = searchQueryVariants(cleanTitle);
  const devHint = (options.developer || '').trim();
  const pubHint = (options.publisher || '').trim();
  const studioTerms: string[] = [];
  if (devHint && !/^(unknown|not specified)$/i.test(devHint)) {
    studioTerms.push(`${cleanTitle} ${devHint}`);
  }
  if (pubHint && pubHint.toLowerCase() !== devHint.toLowerCase() && !/^(unknown|not specified)$/i.test(pubHint)) {
    studioTerms.push(`${cleanTitle} ${pubHint}`);
  }
  const variants = [...new Set([...baseVariants.slice(0, 3), ...studioTerms])];
  const candidates: MetadataCandidate[] = [];

  const [steamRes, gogRes, epicRes, sgdbRes] = await Promise.allSettled([
    // 1. Steam Store Search + App Details
    (async () => {
      const steamItemsById = new Map<number, any>();
      for (const term of variants.slice(0, 4)) {
        try {
          const res = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`);
          if (!res.ok) continue;
          const json: any = await res.json();
          if (!json.items || !Array.isArray(json.items)) continue;
          for (const item of json.items) {
            if (item?.id != null && !steamItemsById.has(item.id)) {
              steamItemsById.set(item.id, item);
            }
          }
        } catch {}
      }

      const items = [...steamItemsById.values()];
      if (items.length === 0) return null;

      const ranked = items.sort(
        (a: any, b: any) => scoreTitleMatch(cleanTitle, b.name || '') - scoreTitleMatch(cleanTitle, a.name || '')
      );
      let best = pickBestTitleMatch(cleanTitle, ranked, (item: any) => item.name || '', 150) || ranked[0];

      let details: any = null;
      let topAppId: number | null = null;
      if (best) {
        // When developer or publisher hint is given, inspect top 2 candidates to prefer the studio match
        const toInspect = (devHint || pubHint) ? ranked.slice(0, 2) : [best];
        for (const candidateApp of toInspect) {
          try {
            const dRes = await fetch(`https://store.steampowered.com/api/appdetails?appids=${candidateApp.id}&l=english`);
            if (dRes.ok && candidateApp.id != null) {
              const dJson: any = await dRes.json();
              const dData = dJson[candidateApp.id]?.data;
              if (dData) {
                if (!details) {
                  details = dData;
                  topAppId = candidateApp.id;
                  best = candidateApp;
                }
                const cDev = Array.isArray(dData.developers) ? dData.developers.join(', ') : String(dData.developers || '');
                const cPub = Array.isArray(dData.publishers) ? dData.publishers.join(', ') : String(dData.publishers || '');
                if (matchesStudioHint(cDev, devHint) || matchesStudioHint(cPub, pubHint) || matchesStudioHint(cDev, pubHint)) {
                  details = dData;
                  topAppId = candidateApp.id;
                  best = candidateApp;
                  break;
                }
              }
            }
          } catch {}
        }
      }

      return { best, ranked, details, topAppId };
    })(),

    // 2. GOG Catalog Search (Free Public CDN API with full description expansion)
    (async () => {
      const gogProductsById = new Map<string, any>();
      for (const term of variants.slice(0, 4)) {
        try {
          const res = await fetch(`https://catalog.gog.com/v1/catalog?query=${encodeURIComponent(term)}&limit=6`);
          if (!res.ok) continue;
          const json: any = await res.json();
          const prods = json?.products;
          if (prods && Array.isArray(prods)) {
            for (const p of prods) {
              if (p?.id != null && !gogProductsById.has(String(p.id))) {
                gogProductsById.set(String(p.id), p);
              }
            }
          }
        } catch {}
      }
      const products = [...gogProductsById.values()].sort((a: any, b: any) => {
        const aDev = Array.isArray(a.developers) ? a.developers.join(', ') : '';
        const aPub = Array.isArray(a.publishers) ? a.publishers.join(', ') : '';
        const bDev = Array.isArray(b.developers) ? b.developers.join(', ') : '';
        const bPub = Array.isArray(b.publishers) ? b.publishers.join(', ') : '';
        const aBonus = (matchesStudioHint(aDev, devHint) ? 140 : 0) + (matchesStudioHint(aPub, pubHint) ? 120 : 0);
        const bBonus = (matchesStudioHint(bDev, devHint) ? 140 : 0) + (matchesStudioHint(bPub, pubHint) ? 120 : 0);
        return (scoreTitleMatch(cleanTitle, b.title || '') + bBonus) - (scoreTitleMatch(cleanTitle, a.title || '') + aBonus);
      });
      // Fetch full synopsis for top 2 products
      for (const p of products.slice(0, 2)) {
        try {
          const descRes = await fetch(`https://api.gog.com/products/${p.id}?expand=description`);
          if (descRes.ok) {
            const descJson: any = await descRes.json();
            const rawLead = (descJson.description?.lead || '').replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
            const rawFull = (descJson.description?.full || '').replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
            const clean = (rawLead && rawLead.length > 50) ? rawLead : rawFull;
            if (clean) p.description = clean.length > 800 ? clean.slice(0, 800).trim() + '...' : clean;
          }
        } catch {}
      }
      return products;
    })(),

    // 3. Epic Games Store Search (Free Public CDN API with smart slug matching)
    (async () => {
      const epicPages: any[] = [];
      const triedSlugs = new Set<string>();
      for (const term of variants.slice(0, 3)) {
        const s1 = term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const s2 = term.split(':')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const s3 = s1.replace(/-5$/, '-v').replace(/-4$/, '-iv').replace(/-3$/, '-iii').replace(/-2$/, '-ii');
        const s4 = s1.replace(/^(the-)/, '');
        for (const slug of [s1, s2, s3, s4]) {
          if (!slug || triedSlugs.has(slug)) continue;
          triedSlugs.add(slug);
          try {
            const res = await fetch(`https://store-content-ipv4.ak.epicgames.com/api/en-US/content/products/${encodeURIComponent(slug)}`);
            if (!res.ok) continue;
            const json: any = await res.json();
            const page = json.pages?.[0]?.data;
            if (page) {
              epicPages.push(page);
              break;
            }
          } catch {}
        }
      }
      return epicPages;
    })(),

    // 4. SteamGridDB Search (If Key Supplied)
    (async () => {
      const key = options.steamGridDbKey;
      if (!key) return null;
      try {
        const sgdbById = new Map<number, any>();
        for (const term of variants.slice(0, 2)) {
          const res = await fetch(`https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(term)}`, {
            headers: { Authorization: `Bearer ${key}` },
          });
          if (!res.ok) continue;
          const json: any = await res.json();
          if (json.data && Array.isArray(json.data)) {
            for (const g of json.data) {
              if (g?.id != null && !sgdbById.has(g.id)) sgdbById.set(g.id, g);
            }
          }
        }
        const games = [...sgdbById.values()];
        if (games.length === 0) return null;
        const best = pickBestTitleMatch(cleanTitle, games, (g: any) => g.name || '', 180);
        const game = best || games[0];
        if (!game) return null;


        const [gridsRes, squareGridsRes, heroesRes, logosRes, iconsRes] = await Promise.all([
          fetch(`https://www.steamgriddb.com/api/v2/grids/game/${game.id}?dimensions=600x900,342x482,660x930`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null),
          fetch(`https://www.steamgriddb.com/api/v2/grids/game/${game.id}?dimensions=512x512,1024x1024`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null),
          fetch(`https://www.steamgriddb.com/api/v2/heroes/game/${game.id}`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null),
          fetch(`https://www.steamgriddb.com/api/v2/logos/game/${game.id}`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null),
          fetch(`https://www.steamgriddb.com/api/v2/icons/game/${game.id}`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null),
        ]);

        const grids = gridsRes && gridsRes.ok ? (await gridsRes.json()).data : [];
        const squareGrids = squareGridsRes && squareGridsRes.ok ? (await squareGridsRes.json()).data : [];
        const heroes = heroesRes && heroesRes.ok ? (await heroesRes.json()).data : [];
        const logos = logosRes && logosRes.ok ? (await logosRes.json()).data : [];
        const icons = iconsRes && iconsRes.ok ? (await iconsRes.json()).data : [];
        return { game, grids, squareGrids, heroes, logos, icons };
      } catch {
        return null;
      }
    })(),
  ]);

  // Process Steam results
  if (steamRes.status === 'fulfilled' && steamRes.value) {
    const { best, ranked, details, topAppId } = steamRes.value;
    if (details && topAppId) {
      const cleanSummary = (details.short_description || details.about_the_game || '')
        .replace(/<[^>]*>?/gm, '')
        .trim();
      const steamTitle = details.name || best?.name || cleanTitle;
      const dev = Array.isArray(details.developers) ? details.developers.filter(Boolean).join(', ') : (details.developers || '');
      const pub = Array.isArray(details.publishers) ? details.publishers.filter(Boolean).join(', ') : (details.publishers || '');

      if (isCloseTitleMatch(cleanTitle, steamTitle, 180)) {
        result.metadata = {
          title: steamTitle,
          summary: cleanSummary,
          developer: dev,
          publisher: pub || dev,
          releaseDate: details.release_date?.date || '',
          rating: details.metacritic?.score || undefined,
          ratingDesc: details.metacritic?.score ? 'Metacritic' : undefined,
          genres: Array.isArray(details.genres) ? details.genres.map((g: any) => g.description) : [],
          coverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_600x900_2x.jpg`,
          heroUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_hero.jpg`,
          logoUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/logo.png`,
          sourceProvider: 'Steam',
        };
      }

      candidates.push({
        provider: 'Steam',
        title: steamTitle,
        summary: cleanSummary,
        developer: dev,
        publisher: pub || dev,
        releaseDate: details.release_date?.date || '',
        rating: details.metacritic?.score || undefined,
        ratingDesc: details.metacritic?.score ? 'Metacritic' : undefined,
        genres: Array.isArray(details.genres) ? details.genres.map((g: any) => g.description) : [],
        coverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_600x900_2x.jpg`,
        heroUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_hero.jpg`,
        logoUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/logo.png`,
      });

      // Steam official hero, background and full HD screenshots
      result.heroes.push({
        id: `steam-${topAppId}-hero`,
        url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_hero.jpg`,
        thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/library_hero.jpg`,
        score: 130,
        style: 'hero',
        source: 'Steam Hero',
        name: steamTitle,
      });

      result.heroes.push({
        id: `steam-${topAppId}-header`,
        url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/header.jpg`,
        thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/header.jpg`,
        score: 100,
        style: 'header',
        source: 'Steam Header',
        name: steamTitle,
      });

      if (details.background_raw) {
        result.heroes.push({
          id: `steam-${topAppId}-bg-raw`,
          url: details.background_raw,
          thumb: details.background_raw,
          score: 115,
          style: 'hero',
          source: 'Steam Wallpaper',
          name: steamTitle,
        });
      }

      if (details.background) {
        result.heroes.push({
          id: `steam-${topAppId}-bg`,
          url: details.background,
          thumb: details.background,
          score: 105,
          style: 'hero',
          source: 'Steam Backdrop',
          name: steamTitle,
        });
      }

      if (Array.isArray(details.screenshots)) {
        details.screenshots.slice(0, 15).forEach((s: any, idx: number) => {
          if (s?.path_full) {
            result.heroes.push({
              id: `steam-${topAppId}-ss-${s.id || idx}`,
              url: s.path_full,
              thumb: s.path_thumbnail || s.path_full,
              score: 95 - idx,
              style: 'screenshot',
              source: `Steam Screenshot ${idx + 1}`,
              name: steamTitle,
            });
          }
        });
      }

      // Steam official logo
      result.logos.push({
        id: `steam-${topAppId}-logo`,
        url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/logo.png`,
        thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${topAppId}/logo.png`,
        score: 130,
        style: 'logo',
        source: 'Steam Logo',
        name: steamTitle,
      });
    }

    // Add covers and alternate art from ranked Steam matches (skipping DLC/Soundtrack/Demo clutter)
    const queryHasAddon = /\b(dlc|soundtrack|ost|demo|artbook|pack|bundle)\b/i.test(cleanTitle);
    for (const item of ranked.slice(0, 6)) {
      const itemName = item.name || '';
      if (!queryHasAddon && item.id !== topAppId && /\b(dlc|soundtrack|ost|demo|artbook|skin|bundle|pack|season pass|cosmetic|upgrade|bonus)\b/i.test(itemName)) {
        continue;
      }
      const appId = item.id;
      const matchScore = scoreTitleMatch(cleanTitle, itemName);
      if (item.id !== topAppId && matchScore < 120) continue;
      const assetBase = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}`;
      result.covers.push({
        id: `steam-${appId}-vertical`,
        url: `${assetBase}/library_600x900_2x.jpg`,
        thumb: `${assetBase}/library_600x900.jpg`,
        score: matchScore,
        style: 'vertical',
        source: 'Steam Store',
        name: itemName,
      });
      result.covers.push({
        id: `steam-${appId}-capsule`,
        url: `${assetBase}/capsule_616x353.jpg`,
        thumb: `${assetBase}/capsule_231x87.jpg`,
        score: Math.max(0, matchScore - 25),
        style: 'capsule',
        source: 'Steam Capsule',
        name: itemName,
      });
      result.heroes.push({
        id: `steam-${appId}-hero-alt`,
        url: `${assetBase}/library_hero.jpg`,
        thumb: `${assetBase}/library_hero.jpg`,
        score: matchScore,
        style: 'hero',
        source: 'Steam Hero',
        name: itemName,
      });
      result.logos.push({
        id: `steam-${appId}-logo-alt`,
        url: `${assetBase}/logo.png`,
        thumb: `${assetBase}/logo.png`,
        score: matchScore,
        style: 'logo',
        source: 'Steam Logo',
        name: itemName,
      });
    }
  }

  // Process GOG results
  if (gogRes.status === 'fulfilled' && Array.isArray(gogRes.value)) {
    for (const p of gogRes.value) {
      const pTitle = p.title || '';
      const matchScore = scoreTitleMatch(cleanTitle, pTitle);
      const dev = Array.isArray(p.developers) ? p.developers.filter(Boolean).join(', ') : '';
      const pub = Array.isArray(p.publishers) ? p.publishers.filter(Boolean).join(', ') : '';

      // Populate or augment metadata from GOG
      if (!result.metadata && isCloseTitleMatch(cleanTitle, pTitle, 180)) {
        const genres = Array.isArray(p.genres) ? p.genres.map((g: any) => g.name || g.slug || g).filter(Boolean) : [];
        result.metadata = {
          title: pTitle,
          summary: p.description || undefined,
          developer: dev,
          publisher: pub || dev,
          releaseDate: p.releaseDate ? p.releaseDate.replace(/\./g, '-') : '',
          rating: p.reviewsRating ? Math.round(p.reviewsRating * 2) : undefined,
          ratingDesc: p.reviewsRating ? 'GOG Rating' : undefined,
          genres,
          coverUrl: p.coverVertical || undefined,
          heroUrl: p.galaxyBackgroundImage || undefined,
          logoUrl: p.logo || undefined,
          sourceProvider: 'GOG',
        };
      } else if (result.metadata) {
        if (!result.metadata.developer && dev) result.metadata.developer = dev;
        if (!result.metadata.publisher && (pub || dev)) result.metadata.publisher = pub || dev;
        if (!result.metadata.releaseDate && p.releaseDate) result.metadata.releaseDate = p.releaseDate.replace(/\./g, '-');
        if (!result.metadata.summary && p.description) result.metadata.summary = p.description;
        if (!result.metadata.rating && p.reviewsRating) {
          result.metadata.rating = Math.round(p.reviewsRating * 2);
          result.metadata.ratingDesc = 'GOG Rating';
        }
      }

      if (!candidates.some((c) => c.provider === 'GOG')) {
        const genres = Array.isArray(p.genres) ? p.genres.map((g: any) => g.name || g.slug || g).filter(Boolean) : [];
        candidates.push({
          provider: 'GOG',
          title: pTitle,
          summary: p.description || undefined,
          developer: dev,
          publisher: pub || dev,
          releaseDate: p.releaseDate ? p.releaseDate.replace(/\./g, '-') : '',
          rating: p.reviewsRating ? Math.round(p.reviewsRating * 2) : undefined,
          ratingDesc: p.reviewsRating ? 'GOG User Score' : undefined,
          genres,
          coverUrl: p.coverVertical || undefined,
          heroUrl: p.galaxyBackgroundImage || undefined,
          logoUrl: p.logo || undefined,
        });
      }


      // GOG Vertical Cover
      if (p.coverVertical) {
        result.covers.push({
          id: `gog-${p.id}-cover`,
          url: p.coverVertical,
          thumb: p.coverVertical,
          score: matchScore + 10,
          style: 'vertical',
          source: 'GOG Store',
          name: pTitle,
        });
      }

      // GOG Galaxy Hero Banner
      if (p.galaxyBackgroundImage) {
        result.heroes.push({
          id: `gog-${p.id}-galaxy-bg`,
          url: p.galaxyBackgroundImage,
          thumb: p.galaxyBackgroundImage,
          score: matchScore + 15,
          style: 'hero',
          source: 'GOG Hero',
          name: pTitle,
        });
      }

      // GOG Full HD Screenshots as Heroes
      if (Array.isArray(p.screenshots)) {
        p.screenshots.slice(0, 10).forEach((s: string, idx: number) => {
          const hdUrl = s.replace('{formatter}', '1920');
          result.heroes.push({
            id: `gog-${p.id}-ss-${idx}`,
            url: hdUrl,
            thumb: s.replace('{formatter}', '640'),
            score: matchScore - idx,
            style: 'screenshot',
            source: `GOG Wallpaper ${idx + 1}`,
            name: pTitle,
          });
        });
      }

      // GOG Transparent PNG Logo
      if (p.logo) {
        result.logos.push({
          id: `gog-${p.id}-logo`,
          url: p.logo,
          thumb: p.logo,
          score: matchScore + 20,
          style: 'logo',
          source: 'GOG Logo',
          name: pTitle,
        });
      }
    }
  }

  // Process Epic Games Store results
  if (epicRes.status === 'fulfilled' && Array.isArray(epicRes.value)) {
    for (const page of epicRes.value) {
      const about = page.about;
      const hero = page.hero;
      const epicTitle = about?.title || cleanTitle;
      const matchScore = scoreTitleMatch(cleanTitle, epicTitle);
      const dev = about?.developerAttribution || '';
      const pub = about?.publisherAttribution || '';

      if (!result.metadata && isCloseTitleMatch(cleanTitle, epicTitle, 180)) {
        const cleanSummary = (about?.shortDescription || about?.description || '')
          .replace(/<[^>]*>?/gm, '')
          .replace(/^#+\s+/gm, '')
          .trim();
        result.metadata = {
          title: epicTitle,
          summary: cleanSummary || undefined,
          developer: dev,
          publisher: pub || dev,
          coverUrl: hero?.portraitBackgroundImageUrl || undefined,
          heroUrl: hero?.backgroundImageUrl || undefined,
          logoUrl: hero?.logoImage?.src || undefined,
          sourceProvider: 'Epic',
        };
      } else if (result.metadata) {
        if (!result.metadata.developer && dev) result.metadata.developer = dev;
        if (!result.metadata.publisher && (pub || dev)) result.metadata.publisher = pub || dev;
        if (!result.metadata.summary && (about?.shortDescription || about?.description)) {
          result.metadata.summary = (about?.shortDescription || about?.description || '')
            .replace(/<[^>]*>?/gm, '')
            .replace(/^#+\s+/gm, '')
            .trim();
        }
      }

      const cleanSummary = (about?.shortDescription || about?.description || '')
        .replace(/<[^>]*>?/gm, '')
        .replace(/^#+\s+/gm, '')
        .trim();

      if (!candidates.some((c) => c.provider === 'Epic')) {
        candidates.push({
          provider: 'Epic',
          title: epicTitle,
          summary: cleanSummary || undefined,
          developer: dev,
          publisher: pub || dev,
          coverUrl: hero?.portraitBackgroundImageUrl || undefined,
          heroUrl: hero?.backgroundImageUrl || undefined,
          logoUrl: hero?.logoImage?.src || undefined,
        });
      }


      if (hero?.portraitBackgroundImageUrl) {
        result.covers.push({
          id: `epic-${page.id || epicTitle}-cover`,
          url: hero.portraitBackgroundImageUrl,
          thumb: hero.portraitBackgroundImageUrl,
          score: matchScore + 10,
          style: 'vertical',
          source: 'Epic Store',
          name: epicTitle,
        });
      }

      if (hero?.backgroundImageUrl) {
        result.heroes.push({
          id: `epic-${page.id || epicTitle}-hero`,
          url: hero.backgroundImageUrl,
          thumb: hero.backgroundImageUrl,
          score: matchScore + 15,
          style: 'hero',
          source: 'Epic Hero',
          name: epicTitle,
        });
      }

      if (hero?.logoImage?.src) {
        result.logos.push({
          id: `epic-${page.id || epicTitle}-logo`,
          url: hero.logoImage.src,
          thumb: hero.logoImage.src,
          score: matchScore + 20,
          style: 'logo',
          source: 'Epic Logo',
          name: epicTitle,
        });
      }
    }
  }

  // Process SteamGridDB results (if available)
  if (sgdbRes.status === 'fulfilled' && sgdbRes.value) {
    const { game, grids, squareGrids, heroes, logos, icons } = sgdbRes.value;
    const sgdbName = game.name || cleanTitle;

    if (Array.isArray(grids)) {
      for (const g of grids.slice(0, 16)) {
        result.covers.push({
          id: `sgdb-${g.id}`,
          url: g.url,
          thumb: g.thumb || g.url,
          score: g.score || 50,
          style: g.style || 'vertical',
          source: 'SteamGridDB',
          name: sgdbName,
        });
      }
    }

    if (Array.isArray(squareGrids)) {
      for (const sq of squareGrids.slice(0, 16)) {
        result.squareCovers.push({
          id: `sgdb-sqgrid-${sq.id}`,
          url: sq.url,
          thumb: sq.thumb || sq.url,
          score: (sq.score || 60) + 15,
          style: 'square',
          source: 'SteamGridDB 1:1 Grid',
          name: sgdbName,
        });
      }
    }

    if (Array.isArray(icons)) {
      for (const ic of icons.slice(0, 16)) {
        const iconUrl = typeof ic.url === 'string' && ic.url.toLowerCase().endsWith('.ico')
          ? (ic.thumb || ic.url)
          : ic.url;
        result.squareCovers.push({
          id: `sgdb-icon-${ic.id}`,
          url: iconUrl,
          thumb: ic.thumb || iconUrl,
          score: ic.score || 60,
          style: 'square',
          source: 'SteamGridDB Square',
          name: sgdbName,
        });
      }
    }

    if (Array.isArray(heroes)) {
      for (const h of heroes.slice(0, 12)) {
        result.heroes.push({
          id: `sgdb-hero-${h.id}`,
          url: h.url,
          thumb: h.thumb || h.url,
          score: h.score || 50,
          style: 'hero',
          source: 'SteamGridDB Hero',
          name: sgdbName,
        });
      }
    }

    if (Array.isArray(logos)) {
      for (const l of logos.slice(0, 12)) {
        result.logos.push({
          id: `sgdb-logo-${l.id}`,
          url: l.url,
          thumb: l.thumb || l.url,
          score: l.score || 50,
          style: 'logo',
          source: 'SteamGridDB Logo',
          name: sgdbName,
        });
      }
    }
  }

  // Multi-Source Metadata cascade fallback for missing summary/publisher
  if (!result.metadata || !result.metadata.summary || !result.metadata.publisher) {
    try {
      const fallbackMeta = await resolveMultiSourceMetadata(cleanTitle, options);
      if (fallbackMeta) {
        if (!result.metadata) {
          result.metadata = fallbackMeta;
        } else {
          if (!result.metadata.summary && fallbackMeta.summary) result.metadata.summary = fallbackMeta.summary;
          if (!result.metadata.developer && fallbackMeta.developer) result.metadata.developer = fallbackMeta.developer;
          if (!result.metadata.publisher && fallbackMeta.publisher) result.metadata.publisher = fallbackMeta.publisher;
          if (!result.metadata.releaseDate && fallbackMeta.releaseDate) result.metadata.releaseDate = fallbackMeta.releaseDate;
          if (!result.metadata.rating && fallbackMeta.rating) {
            result.metadata.rating = fallbackMeta.rating;
            result.metadata.ratingDesc = fallbackMeta.ratingDesc;
          }
          if ((!result.metadata.genres || result.metadata.genres.length === 0) && fallbackMeta.genres) {
            result.metadata.genres = fallbackMeta.genres;
          }
        }
        if (fallbackMeta.sourceProvider && !candidates.some((c) => c.provider === fallbackMeta.sourceProvider)) {
          candidates.push({
            provider: fallbackMeta.sourceProvider as any,
            title: fallbackMeta.title,
            summary: fallbackMeta.summary,
            developer: fallbackMeta.developer,
            publisher: fallbackMeta.publisher,
            releaseDate: fallbackMeta.releaseDate,
            rating: fallbackMeta.rating,
            ratingDesc: fallbackMeta.ratingDesc,
            genres: fallbackMeta.genres,
            coverUrl: fallbackMeta.coverUrl,
            heroUrl: fallbackMeta.heroUrl,
            logoUrl: fallbackMeta.logoUrl,
          });
        }
      }
    } catch {}
  }

  if (devHint || pubHint) {
    candidates.sort((a, b) => {
      const aMatch = (matchesStudioHint(a.developer, devHint) ? 2 : 0) + (matchesStudioHint(a.publisher, pubHint) ? 1 : 0);
      const bMatch = (matchesStudioHint(b.developer, devHint) ? 2 : 0) + (matchesStudioHint(b.publisher, pubHint) ? 1 : 0);
      return bMatch - aMatch;
    });
    const studioBest = candidates.find(
      (c) => matchesStudioHint(c.developer, devHint) || matchesStudioHint(c.publisher, pubHint)
    );
    if (
      studioBest &&
      (!result.metadata ||
        (!matchesStudioHint(result.metadata.developer, devHint) && !matchesStudioHint(result.metadata.publisher, pubHint)))
    ) {
      result.metadata = {
        ...result.metadata,
        title: studioBest.title || result.metadata?.title || cleanTitle,
        summary: studioBest.summary || result.metadata?.summary,
        developer: studioBest.developer || result.metadata?.developer,
        publisher: studioBest.publisher || studioBest.developer || result.metadata?.publisher,
        releaseDate: studioBest.releaseDate || result.metadata?.releaseDate,
        rating: studioBest.rating !== undefined ? studioBest.rating : result.metadata?.rating,
        ratingDesc: studioBest.ratingDesc || result.metadata?.ratingDesc,
        genres: studioBest.genres && studioBest.genres.length > 0 ? studioBest.genres : result.metadata?.genres,
        coverUrl: studioBest.coverUrl || result.metadata?.coverUrl,
        heroUrl: studioBest.heroUrl || result.metadata?.heroUrl,
        logoUrl: studioBest.logoUrl || result.metadata?.logoUrl,
        sourceProvider: studioBest.provider,
      };
    }
  }

  result.candidates = candidates;

  // Guarantee publisher is never left empty if developer is known
  if (result.metadata && !result.metadata.publisher && result.metadata.developer) {
    result.metadata.publisher = result.metadata.developer;
  }

  // Ensure metadata art is represented in search results
  if (result.metadata) {
    if (result.metadata.coverUrl) {
      result.covers.unshift({
        id: 'meta-primary-cover',
        url: result.metadata.coverUrl,
        thumb: result.metadata.coverUrl,
        score: 200,
        style: 'vertical',
        source: `${result.metadata.sourceProvider || 'Official'} Cover`,
        name: result.metadata.title,
      });
    }
    if (result.metadata.heroUrl) {
      result.heroes.unshift({
        id: 'meta-primary-hero',
        url: result.metadata.heroUrl,
        thumb: result.metadata.heroUrl,
        score: 200,
        style: 'hero',
        source: `${result.metadata.sourceProvider || 'Official'} Hero`,
        name: result.metadata.title,
      });
    }
    if (result.metadata.logoUrl) {
      result.logos.unshift({
        id: 'meta-primary-logo',
        url: result.metadata.logoUrl,
        thumb: result.metadata.logoUrl,
        score: 200,
        style: 'logo',
        source: `${result.metadata.sourceProvider || 'Official'} Logo`,
        name: result.metadata.title,
      });
    }
  }

  // Deduplicate and sort
  result.covers = dedupeArtItems(result.covers).sort((a, b) => (b.score || 0) - (a.score || 0));
  result.squareCovers = dedupeArtItems(result.squareCovers).sort((a, b) => (b.score || 0) - (a.score || 0));
  result.heroes = dedupeArtItems(result.heroes).sort((a, b) => (b.score || 0) - (a.score || 0));
  result.logos = dedupeArtItems(result.logos).sort((a, b) => (b.score || 0) - (a.score || 0));

  return result;
}

// ============================================================================
// HowLongToBeat (HLTB) Provider
// ============================================================================

export interface HltbResult {
  main: number;          // Main story hours
  extra: number;         // Main + extra hours
  completionist: number; // 100% completionist hours
  hltbId?: number;
  gameName?: string;
}

let cachedHltbSearchEndpoint: string | null = null;
let cachedHltbEndpointExpiresAt: number = 0;
let cachedHltbAuth: { token: string; hpKey: string | null; hpVal: string | null; expiresAt: number } | null = null;

export function cleanHltbString(str: string): string {
  return str
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[™®©]/g, '')
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractHltbId(str: string): string | null {
  const trimmed = str.trim();
  const urlMatch = trimmed.match(/(?:howlongtobeat\.com\/game\/)(\d+)/i);
  if (urlMatch) return urlMatch[1];
  const idMatch = trimmed.match(/^(?:id:?|#)?(\d{2,8})$/i);
  if (idMatch) return idMatch[1];
  return null;
}

export async function fetchHltbById(id: string | number, userAgent: string): Promise<HltbResult | null> {
  try {
    const res = await fetch(`https://howlongtobeat.com/game/${id}`, {
      headers: {
        'User-Agent': userAgent,
        'Referer': 'https://howlongtobeat.com/',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/);
    if (!m) return null;
    const nextData = JSON.parse(m[1]);
    const game = nextData?.props?.pageProps?.game?.data?.game?.[0];
    if (!game) return null;
    return {
      gameName: game.game_name,
      hltbId: Number(game.game_id || id),
      main: Math.round((game.comp_main || 0) / 3600),
      extra: Math.round((game.comp_plus || 0) / 3600),
      completionist: Math.round((game.comp_100 || 0) / 3600),
    };
  } catch (err) {
    console.warn(`[HLTB] Failed to fetch game by ID ${id}:`, err);
    return null;
  }
}

async function getHltbSearchEndpoint(userAgent: string): Promise<string> {
  if (cachedHltbSearchEndpoint && Date.now() < cachedHltbEndpointExpiresAt) {
    return cachedHltbSearchEndpoint;
  }
  try {
    const baseRes = await fetch('https://howlongtobeat.com/', {
      headers: { 'User-Agent': userAgent },
    });
    if (baseRes.ok) {
      const html = await baseRes.text();
      const scriptMatches = [...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map((m) => m[1]);
      for (const src of scriptMatches) {
        try {
          const sRes = await fetch(`https://howlongtobeat.com${src}`, {
            headers: { 'User-Agent': userAgent },
          });
          if (sRes.ok) {
            const sText = await sRes.text();
            const m = sText.match(/fetch\s*\(\s*["']\/api\/([a-zA-Z0-9_/]+)[^"']*["']\s*,\s*\{[^}]*method:\s*["']POST["']/i);
            if (m) {
              cachedHltbSearchEndpoint = `/api/${m[1].replace(/\/+$/, '')}`;
              cachedHltbEndpointExpiresAt = Date.now() + 12 * 3600 * 1000; // 12 hours
              return cachedHltbSearchEndpoint;
            }
          }
        } catch {
          // ignore chunk error
        }
      }
    }
  } catch (err) {
    console.warn('[HLTB] Failed to parse chunks for search endpoint, using fallback:', err);
  }
  return '/api/search/site';
}

async function getHltbAuth(searchEndpoint: string, userAgent: string): Promise<{ token: string; hpKey: string | null; hpVal: string | null } | null> {
  if (cachedHltbAuth && Date.now() < cachedHltbAuth.expiresAt) {
    return cachedHltbAuth;
  }
  try {
    const initUrl = `https://howlongtobeat.com${searchEndpoint}/init?t=${Date.now()}`;
    const initRes = await fetch(initUrl, {
      headers: {
        'User-Agent': userAgent,
        'Referer': 'https://howlongtobeat.com/',
        'Origin': 'https://howlongtobeat.com',
      },
    });
    if (!initRes.ok) return null;
    const initData: any = await initRes.json();
    let hpKey: string | null = null;
    let hpVal: string | null = null;
    for (const [k, v] of Object.entries(initData)) {
      if (/key/i.test(k)) hpKey = String(v);
      if (/val/i.test(k)) hpVal = String(v);
    }
    cachedHltbAuth = {
      token: String(initData.token || ''),
      hpKey,
      hpVal,
      expiresAt: Date.now() + 15 * 60 * 1000, // 15 minutes
    };
    return cachedHltbAuth;
  } catch (err) {
    console.warn('[HLTB] Failed to get session token:', err);
    return null;
  }
}

async function executeHltbSearch(searchTerms: string[], userAgent: string, size = 15): Promise<any[]> {
  if (!searchTerms.length) return [];
  const endpoint = await getHltbSearchEndpoint(userAgent);
  let auth = await getHltbAuth(endpoint, userAgent);
  if (!auth) return [];

  const postSearch = async (authToken: string, hpKey: string | null, hpVal: string | null) => {
    const payload = {
      searchType: 'games',
      searchTerms,
      searchPage: 1,
      size,
      searchOptions: {
        games: {
          userId: 0,
          platform: '',
          sortCategory: 'popular',
          rangeCategory: 'main',
          rangeTime: { min: 0, max: 0 },
          gameplay: { perspective: '', flow: '', genre: '' },
          modifier: '',
        },
        users: { sortCategory: 'postcount' },
        filter: '',
        sort: 0,
        randomizer: 0,
      },
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: '*/*',
      'User-Agent': userAgent,
      Referer: 'https://howlongtobeat.com/',
      Origin: 'https://howlongtobeat.com',
      'x-auth-token': authToken,
    };
    if (hpKey && hpVal) {
      headers['x-hp-key'] = hpKey;
      headers['x-hp-val'] = hpVal;
    }

    return await fetch(`https://howlongtobeat.com${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  };

  let res = await postSearch(auth.token, auth.hpKey, auth.hpVal);
  if (res.status === 401 || res.status === 403) {
    cachedHltbAuth = null;
    auth = await getHltbAuth(endpoint, userAgent);
    if (auth) {
      res = await postSearch(auth.token, auth.hpKey, auth.hpVal);
    }
  }

  if (!res.ok) return [];
  const json: any = await res.json();
  return Array.isArray(json?.data) ? json.data : [];
}

function getHltbSearchQueryVariations(rawQuery: string): string[][] {
  const cleaned = cleanHltbString(rawQuery);
  if (!cleaned) return [];

  const variations: string[][] = [];
  const primaryTerms = cleaned.split(/\s+/).filter(Boolean);
  if (primaryTerms.length > 0) variations.push(primaryTerms);

  // Variation 2: Strip punctuation / hyphens (e.g. Marvel's -> Marvels, Spider-Man -> Spider Man)
  const strippedPunct = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const strippedTerms = strippedPunct.split(/\s+/).filter(Boolean);
  if (strippedTerms.length > 0 && strippedPunct !== cleaned) {
    variations.push(strippedTerms);
  }

  // Variation 3: Strip common edition fluff
  const strippedEdition = cleaned
    .replace(/ - (?:Game of the Year|GOTY|Complete|Definitive|Enhanced|Collector's|Digital Deluxe|Deluxe|Standard) Edition/gi, '')
    .replace(/\b(?:Game of the Year|GOTY|Complete|Definitive|Enhanced|Deluxe) Edition\b/gi, '')
    .replace(/\b(?:Remastered|Remake)\b/gi, '')
    .trim();
  const editionTerms = strippedEdition.split(/\s+/).filter(Boolean);
  if (editionTerms.length > 0 && strippedEdition !== cleaned && strippedEdition !== strippedPunct) {
    variations.push(editionTerms);
  }

  // Variation 4: Subtitle cutoff (e.g. "Marvel's Spider-Man: Miles Morales" -> "Marvel's Spider-Man")
  if (cleaned.includes(':') || cleaned.includes(' - ')) {
    const mainTitle = cleaned.split(/[:\-]/)[0].trim();
    const mainTerms = mainTitle.split(/\s+/).filter(Boolean);
    if (mainTerms.length > 0 && mainTitle !== cleaned) {
      variations.push(mainTerms);
    }
  }

  return variations;
}

export async function fetchHltbMetadata(title: string): Promise<HltbResult | null> {
  const rawTitle = title.trim();
  if (!rawTitle) return null;

  const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

  const directId = extractHltbId(rawTitle);
  if (directId) {
    const directResult = await fetchHltbById(directId, userAgent);
    if (directResult) return directResult;
  }

  const cleaned = cleanHltbString(rawTitle);
  const variations = getHltbSearchQueryVariations(rawTitle);

  try {
    for (const terms of variations) {
      const data = await executeHltbSearch(terms, userAgent, 10);
      if (data && data.length > 0) {
        const best = pickBestTitleMatch(cleaned, data, (item: any) => item.game_name || '', 180);
        const match = best || data[0];
        if (match) {
          return {
            gameName: match.game_name,
            hltbId: match.game_id,
            main: Math.round((match.comp_main || 0) / 3600),
            extra: Math.round((match.comp_plus || 0) / 3600),
            completionist: Math.round((match.comp_100 || 0) / 3600),
          };
        }
      }
    }
  } catch (err) {
    console.warn('[HLTB] Search error:', err);
  }
  return null;
}

export async function searchHltbCandidates(query: string): Promise<HltbResult[]> {
  const rawQuery = query.trim();
  if (!rawQuery) return [];

  const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

  const results: HltbResult[] = [];
  const seenIds = new Set<number>();

  const directId = extractHltbId(rawQuery);
  if (directId) {
    const directResult = await fetchHltbById(directId, userAgent);
    if (directResult && directResult.hltbId) {
      results.push(directResult);
      seenIds.add(directResult.hltbId);
    }
  }

  const variations = getHltbSearchQueryVariations(rawQuery);

  try {
    for (const terms of variations) {
      const data = await executeHltbSearch(terms, userAgent, 15);
      if (data && data.length > 0) {
        for (const item of data) {
          const id = Number(item.game_id);
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            results.push({
              gameName: item.game_name,
              hltbId: id,
              main: Math.round((item.comp_main || 0) / 3600),
              extra: Math.round((item.comp_plus || 0) / 3600),
              completionist: Math.round((item.comp_100 || 0) / 3600),
            });
          }
        }
        if (results.length >= 3) break;
      }
    }
  } catch (err) {
    console.warn('[HLTB] Candidate search error:', err);
  }

  return results;
}
