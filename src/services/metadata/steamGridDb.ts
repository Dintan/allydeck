export interface SteamGridSearchResult {
  id: number;
  name: string;
  release_date?: number;
  types: string[];
}

export interface SteamGridImage {
  id: number;
  score: number;
  style: string;
  width: number;
  height: number;
  url: string;
  thumb: string;
  name?: string;
  author: {
    name: string;
    steam64?: string;
    avatar?: string;
  };
}

export interface ScrapedGameMetadata {
  provider?: string;
  title?: string;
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
}

export interface MultiSourceAssets {
  metadata?: ScrapedGameMetadata;
  candidates?: ScrapedGameMetadata[];
  covers: SteamGridImage[];
  squareCovers: SteamGridImage[];
  heroes: SteamGridImage[];
  logos: SteamGridImage[];
}


export interface ProviderOptions {
  rawgKey?: string;
  igdbClientId?: string;
  igdbClientSecret?: string;
  theGamesDbKey?: string;
  developer?: string;
  publisher?: string;
}

export class SteamGridDbService {
  private apiKey: string;
  private providerOptions: ProviderOptions = {};
  private baseUrl = 'https://www.steamgriddb.com/api/v2';

  constructor(apiKey: string = '', providerOptions: ProviderOptions = {}) {
    this.apiKey = apiKey;
    this.providerOptions = providerOptions;
  }

  public setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  public setProviderOptions(options: ProviderOptions): void {
    this.providerOptions = options;
  }

  /** POST body transport — API keys must never travel in URLs (referrers/proxies/logs). */
  private async fetchAssetSearch(
    cleanTitle: string,
    customOptions?: ProviderOptions,
  ): Promise<Response> {
    const o = { ...this.providerOptions, ...customOptions };
    const res = await fetch('/api/covers/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: cleanTitle,
        key: this.apiKey || undefined,
        rawgKey: o.rawgKey,
        igdbClientId: o.igdbClientId,
        igdbClientSecret: o.igdbClientSecret,
        theGamesDbKey: o.theGamesDbKey,
        developer: o.developer?.trim() || undefined,
        publisher: o.publisher?.trim() || undefined,
      }),
    });
    return res;
  }

  public async searchFullAssetsMultiSource(title: string, customOptions?: ProviderOptions): Promise<MultiSourceAssets> {
    const cleanTitle = title.trim();
    const result: MultiSourceAssets = { covers: [], squareCovers: [], heroes: [], logos: [] };
    if (!cleanTitle) return result;

    const opts = { ...this.providerOptions, ...customOptions };

    // 1. Try Native Multi-Engine Backend Search
    try {
      const res = await this.fetchAssetSearch(cleanTitle, opts);
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          if (json.metadata) {
            result.metadata = json.metadata;
          }
          if (Array.isArray(json.candidates)) {
            result.candidates = json.candidates;
          }
          if (Array.isArray(json.covers)) {
            result.covers = json.covers.map((c: any, i: number) => ({
              id: c.id || i,
              score: c.score || 100,
              style: c.style || 'vertical',
              width: 600,
              height: 900,
              url: c.url,
              thumb: c.thumb || c.url,
              name: c.name,
              author: { name: c.source || 'Steam / SGDB' },
            }));
          }
          if (Array.isArray(json.squareCovers)) {
            result.squareCovers = json.squareCovers.map((s: any, i: number) => ({
              id: s.id || i,
              score: s.score || 100,
              style: s.style || 'square',
              width: 512,
              height: 512,
              url: s.url,
              thumb: s.thumb || s.url,
              name: s.name,
              author: { name: s.source || 'Square / Xbox Cover' },
            }));
          }
          if (Array.isArray(json.heroes)) {
            result.heroes = json.heroes.map((h: any, i: number) => ({
              id: h.id || i,
              score: h.score || 100,
              style: h.style || 'hero',
              width: 1920,
              height: 620,
              url: h.url,
              thumb: h.thumb || h.url,
              name: h.name,
              author: { name: h.source || 'Steam / SGDB Hero' },
            }));
          }
          if (Array.isArray(json.logos)) {
            result.logos = json.logos.map((l: any, i: number) => ({
              id: l.id || i,
              score: l.score || 100,
              style: l.style || 'logo',
              width: 600,
              height: 200,
              url: l.url,
              thumb: l.thumb || l.url,
              name: l.name,
              author: { name: l.source || 'Steam / SGDB Logo' },
            }));
          }
          if (result.metadata || (result.candidates && result.candidates.length > 0) || result.covers.length > 0 || result.heroes.length > 0 || result.logos.length > 0) {
            return result;
          }
        }

      }
    } catch (e) {
      console.warn('Backend full asset search error', e);
    }

    // 2. Direct Web Query Fallback (Steam + GOG direct) if backend was empty
    try {
      await Promise.allSettled([
        (async () => {
          const steamRes = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleanTitle)}&l=english&cc=US`);
          if (!steamRes.ok) return;
          const steamJson = await steamRes.json();
          if (steamJson.items && Array.isArray(steamJson.items)) {
            for (const item of steamJson.items.slice(0, 8)) {
              const appId = item.id;
              result.covers.push({
                id: appId,
                score: 100,
                style: 'vertical',
                width: 600,
                height: 900,
                url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
                thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
                author: { name: item.name },
              });
              result.heroes.push({
                id: appId * 10,
                score: 100,
                style: 'hero',
                width: 1920,
                height: 620,
                url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`,
                thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`,
                author: { name: item.name },
              });
              result.logos.push({
                id: appId * 100,
                score: 100,
                style: 'logo',
                width: 600,
                height: 200,
                url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/logo.png`,
                thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/logo.png`,
                author: { name: item.name },
              });
            }
          }
        })(),
        (async () => {
          const gogRes = await fetch(`https://catalog.gog.com/v1/catalog?query=${encodeURIComponent(cleanTitle)}&limit=4`);
          if (!gogRes.ok) return;
          const gogJson = await gogRes.json();
          if (gogJson.products && Array.isArray(gogJson.products)) {
            for (const p of gogJson.products) {
              if (p.coverVertical) {
                result.covers.push({
                  id: p.id,
                  score: 95,
                  style: 'vertical',
                  width: 600,
                  height: 900,
                  url: p.coverVertical,
                  thumb: p.coverVertical,
                  author: { name: p.title },
                });
              }
              if (p.galaxyBackgroundImage) {
                result.heroes.push({
                  id: p.id * 10,
                  score: 95,
                  style: 'hero',
                  width: 1920,
                  height: 1080,
                  url: p.galaxyBackgroundImage,
                  thumb: p.galaxyBackgroundImage,
                  author: { name: p.title },
                });
              }
              if (p.logo) {
                result.logos.push({
                  id: p.id * 100,
                  score: 95,
                  style: 'logo',
                  width: 600,
                  height: 200,
                  url: p.logo,
                  thumb: p.logo,
                  author: { name: p.title },
                });
              }
            }
          }
        })(),
      ]);
    } catch (directErr) {
      console.warn('Direct web query fallback error', directErr);
    }

    return result;
  }

  public async searchCoversMultiSource(title: string): Promise<SteamGridImage[]> {
    const cleanTitle = title.trim();
    if (!cleanTitle) return [];

    // 1. Try Native Multi-Engine Backend Search
    try {
      const res = await this.fetchAssetSearch(cleanTitle);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.covers) && json.covers.length > 0) {
          return json.covers.map((c: any, index: number) => ({
            id: c.id || index,
            score: c.score || 100,
            style: c.style || 'vertical',
            width: 600,
            height: 900,
            url: c.url,
            thumb: c.thumb || c.url,
            author: { name: c.source || 'Steam / SGDB' },
          }));
        }
      }
    } catch (e) {
      console.warn('Backend cover search failed, falling back to direct web query', e);
    }

    // 2. Direct Steam Store Search Fallback (Zero API Key)
    try {
      const steamRes = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleanTitle)}&l=english&cc=US`);
      if (steamRes.ok) {
        const steamJson = await steamRes.json();
        if (steamJson.items && Array.isArray(steamJson.items) && steamJson.items.length > 0) {
          return steamJson.items.slice(0, 8).map((item: any) => ({
            id: item.id,
            score: 100,
            style: 'vertical',
            width: 600,
            height: 900,
            url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/library_600x900_2x.jpg`,
            thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/library_600x900_2x.jpg`,
            author: { name: item.name },
          }));
        }
      }
    } catch (err) {
      console.warn('Direct steam store search error', err);
    }

    // 3. Direct SteamGridDB Search Fallback
    try {
      const results = await this.searchGame(cleanTitle);
      if (results.length > 0) {
        return await this.getGrids(results[0].id);
      }
    } catch (err) {
      console.warn('Direct SGDB search error', err);
    }

    return [];
  }

  public async searchGame(title: string): Promise<SteamGridSearchResult[]> {
    const effectiveKey = this.apiKey || 'b81628d009fa5d691bc2e8dcf514210d';
    try {
      const response = await fetch(`${this.baseUrl}/search/autocomplete/${encodeURIComponent(title)}`, {
        headers: {
          Authorization: `Bearer ${effectiveKey}`,
        },
      });

      if (!response.ok) {
        throw new Error(`SteamGridDB API error: ${response.statusText}`);
      }

      const json = await response.json();
      return json.data || [];
    } catch (e) {
      console.error('Failed to search SteamGridDB:', e);
      return [];
    }
  }

  public async getGrids(gameId: number | string): Promise<SteamGridImage[]> {
    const effectiveKey = this.apiKey || 'b81628d009fa5d691bc2e8dcf514210d';
    try {
      const response = await fetch(`${this.baseUrl}/grids/game/${gameId}`, {
        headers: { Authorization: `Bearer ${effectiveKey}` },
      });
      const json = await response.json();
      return json.data || [];
    } catch (e) {
      console.error('Failed to fetch grids:', e);
      return [];
    }
  }

  public async getHeroes(gameId: number | string): Promise<SteamGridImage[]> {
    if (!this.apiKey) return [];
    try {
      const response = await fetch(`${this.baseUrl}/heroes/game/${gameId}`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      const json = await response.json();
      return json.data || [];
    } catch (e) {
      console.error('Failed to fetch heroes:', e);
      return [];
    }
  }

  public async getLogos(gameId: number | string): Promise<SteamGridImage[]> {
    if (!this.apiKey) return [];
    try {
      const response = await fetch(`${this.baseUrl}/logos/game/${gameId}`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      const json = await response.json();
      return json.data || [];
    } catch (e) {
      console.error('Failed to fetch logos:', e);
      return [];
    }
  }

  /**
   * Automatically fetch and bundle high-res vertical grid, hero banner, and logo for a title
   */
  public async fetchFullAssets(title: string): Promise<{
    coverUrl?: string;
    heroUrl?: string;
    logoUrl?: string;
    iconUrl?: string;
  }> {
    const searchResults = await this.searchGame(title);
    if (!searchResults.length) return {};

    const targetId = searchResults[0].id;
    const [grids, heroes, logos] = await Promise.all([
      this.getGrids(targetId),
      this.getHeroes(targetId),
      this.getLogos(targetId),
    ]);

    return {
      coverUrl: grids.length > 0 ? grids[0].url : undefined,
      heroUrl: heroes.length > 0 ? heroes[0].url : undefined,
      logoUrl: logos.length > 0 ? logos[0].url : undefined,
    };
  }
}
