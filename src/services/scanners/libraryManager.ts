import { Game, ScannerSettings, HltbData } from '../../types';

const STORAGE_KEY = 'allydeck_verified_games_v4';
const HIDDEN_STORAGE_KEY = 'allydeck_hidden_games_v1';
// Permanent metadata vault — user edits are stored here and NEVER wiped by a scan.
// This ensures custom names, favorites, covers, and playtime survive drive disconnects.
const META_CACHE_KEY = 'allydeck_meta_cache_v2';
const LEGACY_META_KEY = 'allydeck_meta_cache_v1';

export type GameMeta = {
  title?: string;
  isFavorite?: boolean;
  coverUrl?: string;
  squareCoverUrl?: string;
  heroUrl?: string;
  logoUrl?: string;
  summary?: string;
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  rating?: number;
  ratingDesc?: string;
  genres?: string[];
  playTimeMinutes?: number;
  lastPlayed?: number;
  hltb?: HltbData;
  executablePath?: string;
  launchUri?: string;
};

const NON_GAME_PATTERNS = [
  'program files', 'program files (x86)', 'pc game', 'pc games',
  'playnite', 'playnitefse', 'stabilitymatrix', 'uesaveeditor', 'saveeditor', 'modorganizer',
  'vortex', 'cheatengine', 'fluffy', 'weimod', 'trainer', 'dxsetup', 'reshade',
  'blender', 'blender addons', 'unity', 'unreal', 'unrealengine', 'epic online services',
  'whiteboard', 'fingerprint', 'track point', 'nvidia control panel', 'bing',
  'amazon music', 'winget', 'family', 'xbox identity', 'tcui', 'video extension',
  'webp', 'encoder', 'runtime', 'ddlm', 'feedback hub', 'prime video', 'journal',
  'sticky notes', 'sandboxie', 'quick menu', 'handwriting', 'widgets', 'todos',
  'weather', 'dolby', 'settingsfor enterprise', 'paint', 'automate desktop',
  'camera', 'aimgr', 'raw image', 'clipchamp', 'web experience', 'your phone',
  'cross device', 'gaming overlay', 'speech', 'get help', 'start experiences',
  'zune', 'copilot', 'windows store', 'alarms', 'gaming services', 'store purchase',
  'biglybt', 'torrent', 'bittorrent', 'utorrent', 'qbittorrent', 'transmission',
  'vlc', 'media player', 'mpc-hc', 'potplayer', 'kodi', 'obs', 'streamlabs',
  'geforce', 'armoury crate', 'discord', 'spotify', 'telegram', 'whatsapp',
  'slack', 'zoom', 'teams', 'visual studio', 'vscode', 'notepad', 'notepad++',
  'calculator', '7-zip', 'winrar', 'msi afterburner', 'rtss', 'hwinfo',
  'cpu-z', 'gpu-z', 'g-helper', 'handheld companion', 'onedrive', 'dropbox',
  'google drive', 'my drive', 'powerbi', 'office', 'excel', 'word', 'powerpoint', 'outlook',
  'acrobat', 'adobe', 'authy', 'keepass', '1password', 'bitwarden', 'cmd',
  'powershell', 'terminal', 'git', 'node', 'python', 'java', 'docker',
  'claude', 'claude code', 'claude-code', 'claude code main', 'calibre', 'geist_mono'
];

export function isNonGameTitle(title: string): boolean {
  const t = title.toLowerCase().trim();
  if (['games', 'pc games', 'my games', 'game', 'program files', 'program files (x86)', 'binaries', 'win64', 'win32', 'my drive'].includes(t)) {
    return true;
  }
  for (const p of NON_GAME_PATTERNS) {
    if (t === p || t.includes(p)) return true;
  }
  return false;
}

export function inferGameTitleFromPath(filePath: string): string {
  if (!filePath) return 'New Game';
  const clean = filePath.replace(/\\/g, '/');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length === 0) return 'New Game';

  const rawFilename = parts[parts.length - 1];
  const filenameWithoutExt = rawFilename.replace(/\.[a-z0-9]+$/i, '');

  const GENERIC_EXES = new Set([
    'game', 'shipping', 'launcher', 'client', 'play', 'start', 'main', 'run',
    'app', 'boot', 'win64', 'win32', 'loader', 'game_x64', 'game-x64', 'startgame',
    'ue4game', 'ue4game-win64-shipping', 'unitycrashhandler64', 'crashpad_handler',
    'bootstrapper', 'updater', 'patcher', 'dedicated', 'gamelaunchhelper', 'content'
  ]);

  const SKIP_FOLDERS = new Set([
    'bin', 'binaries', 'win64', 'win32', 'x64', 'x86', 'game', 'games', 'shipping',
    'release', 'app', 'retail', 'client', 'build', 'dist', 'standalone', 'engine',
    'common', 'source', 'system', 'launcher', 'pc', 'ship', 'content', 'steamapps',
    'xboxgames'
  ]);

  const lowerName = filenameWithoutExt.toLowerCase().replace(/[-_]+/g, '');
  const isGeneric = GENERIC_EXES.has(filenameWithoutExt.toLowerCase()) || 
                    lowerName.includes('shipping') || 
                    lowerName.includes('crashhandler') ||
                    filenameWithoutExt.length <= 2;

  let candidate = filenameWithoutExt;

  if (isGeneric && parts.length > 1) {
    for (let i = parts.length - 2; i >= 0; i--) {
      const folder = parts[i].trim();
      const lowerFolder = folder.toLowerCase();
      if (!SKIP_FOLDERS.has(lowerFolder) && !lowerFolder.endsWith('drive') && !/^[a-z]:$/i.test(folder) && folder.length > 2) {
        candidate = folder;
        break;
      }
    }
  }

  let formatted = candidate
    .replace(/v\d+(\.\d+)*$/i, '')
    .replace(/[\[\(].*?[\]\)]/g, '')
    .replace(/[-_.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

  if (formatted) {
    formatted = formatted
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return formatted;
  }

  return filenameWithoutExt || 'New Game';
}

export function filterRealGamesOnly(games: Game[]): Game[] {
  return games.filter(g => {
    if (!g.title) return false;
    // Verified store games or manually added games are never stripped by heuristic checks
    if (g.source === 'steam' || g.source === 'epic' || g.source === 'gog' || g.source === 'xbox' || g.id.startsWith('manual_')) {
      return true;
    }
    if (isNonGameTitle(g.title)) return false;
    return true;
  });
}

interface NormalizedVault {
  v: 2;
  data: Record<string, GameMeta>;      // Canonical ID -> full metadata payload
  aliases: Record<string, string>;   // Alias key -> Canonical ID
}

const GENERIC_ALIAS_FOLDERS = new Set([
  'content', 'bin', 'binaries', 'win64', 'win32', 'x64', 'x86', 'game', 'games',
  'shipping', 'release', 'app', 'retail', 'client', 'build', 'dist', 'standalone',
  'engine', 'common', 'source', 'system', 'launcher', 'pc', 'ship', 'steamapps',
  'xboxgames'
]);

const GENERIC_ALIAS_EXES = new Set([
  'gamelaunchhelper', 'game', 'shipping', 'launcher', 'client', 'play', 'start',
  'main', 'run', 'app', 'boot', 'win64', 'win32', 'loader', 'gamex64', 'startgame',
  'ue4game', 'ue4gamewin64shipping', 'unitycrashhandler64', 'crashpadhandler',
  'bootstrapper', 'updater', 'patcher', 'dedicated'
]);

export class LibraryManager {
  private memoryGames: Game[] | null = null;

  // ── Permanent Normalized Metadata Vault ───────────────────────────────────
  // Stores the full GameMeta record ONCE per canonical ID, with lightweight
  // alias pointers for folder names, relative paths, exe names, and titles.
  // This keeps localStorage footprint < 150KB for 200+ games.

  private normalizeKey(str?: string): string {
    if (!str) return '';
    return str.toLowerCase().replace(/\\/g, '/').replace(/^[a-z]:\//i, '').replace(/[^a-z0-9]/g, '');
  }

  private getFolderBase(dir?: string): string {
    if (!dir) return '';
    const clean = dir.replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = clean.split('/');
    const base = this.normalizeKey(parts[parts.length - 1] || '');
    if (!base || GENERIC_ALIAS_FOLDERS.has(base) || base.length <= 2) return '';
    return base;
  }

  private getExeBase(exePath?: string): string {
    if (!exePath) return '';
    const clean = exePath.replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = clean.split('/');
    const file = parts[parts.length - 1] || '';
    const base = this.normalizeKey(file.replace(/\.exe$/i, ''));
    if (
      !base ||
      GENERIC_ALIAS_EXES.has(base) ||
      base.includes('shipping') ||
      base.includes('crashhandler') ||
      base.length <= 2
    ) {
      return '';
    }
    return base;
  }

  private getRelPathKey(dir?: string): string {
    if (!dir) return '';
    const noDrive = dir.replace(/^[a-z]:[\\/]/i, '').replace(/\\/g, '/').toLowerCase().trim();
    return this.normalizeKey(noDrive);
  }

  private doesTitleFitPath(title: string, g: Game): boolean {
    if (!title) return false;
    const stopWords = new Set([
      'the', 'and', 'for', 'edition', 'game', 'year', 'complete', 'definitive',
      'directors', 'cut', 'remastered', 'enhanced', 'goty'
    ]);
    const words = title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3 && !stopWords.has(w));
    if (words.length === 0) return true;
    const haystack = `${g.installDir || ''} ${g.executablePath || ''} ${g.id || ''}`
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    return words.some(w => haystack.includes(w));
  }

  private healCrossGameBleed(games: Game[]): { games: Game[]; healed: boolean } {
    let healed = false;
    const result = games.map(g => {
      const gTitleNorm = this.normalizeKey(g.title);
      const duplicatePeer = games.find(other => {
        if (other.id === g.id) return false;
        const sameTitle = gTitleNorm && this.normalizeKey(other.title) === gTitleNorm;
        const sameSummary = Boolean(g.summary && other.summary && g.summary.length > 20 && g.summary === other.summary);
        return sameTitle || sameSummary;
      });
      if (!duplicatePeer) return g;

      const gFits = this.doesTitleFitPath(g.title, g);
      const peerFits = this.doesTitleFitPath(duplicatePeer.title, duplicatePeer);
      const inferredFromPath = inferGameTitleFromPath(g.installDir || g.executablePath || '');
      const inferredNorm = this.normalizeKey(inferredFromPath);

      const isBleedVictim =
        (!gFits && peerFits) ||
        (!gFits && inferredNorm && inferredNorm !== 'newgame' && inferredNorm !== gTitleNorm);

      if (isBleedVictim && inferredFromPath && inferredFromPath !== 'New Game') {
        healed = true;
        return {
          ...g,
          title: inferredFromPath,
          developer: undefined,
          publisher: undefined,
          releaseDate: undefined,
          rating: undefined,
          ratingDesc: undefined,
          genres: undefined,
          summary: undefined,
        };
      }
      return g;
    });

    return { games: result, healed };
  }

  private getVault(): NormalizedVault {
    try {
      const data = localStorage.getItem(META_CACHE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed && parsed.v === 2 && parsed.data && parsed.aliases) {
          return parsed as NormalizedVault;
        }
      }

      // Auto-migrate legacy v1 flat cache if present
      const legacyData = localStorage.getItem(LEGACY_META_KEY);
      if (legacyData) {
        const legacy = JSON.parse(legacyData);
        const vault: NormalizedVault = { v: 2, data: {}, aliases: {} };
        if (legacy && typeof legacy === 'object') {
          for (const [k, v] of Object.entries(legacy)) {
            if (v && typeof v === 'object') {
              vault.data[k] = v as GameMeta;
              vault.aliases[k] = k;
            }
          }
        }
        localStorage.setItem(META_CACHE_KEY, JSON.stringify(vault));
        localStorage.removeItem(LEGACY_META_KEY);
        return vault;
      }
    } catch (e) {
      console.error('Failed to load normalized vault', e);
    }
    return { v: 2, data: {}, aliases: {} };
  }

  public saveGameMeta(game: Game): void {
    try {
      const vault = this.getVault();
      const canonicalId = game.id;
      const meta: GameMeta = {
        title: game.title,
        isFavorite: game.isFavorite,
        coverUrl: game.coverUrl,
        squareCoverUrl: game.squareCoverUrl,
        heroUrl: game.heroUrl,
        logoUrl: game.logoUrl,
        summary: game.summary,
        developer: game.developer,
        publisher: game.publisher,
        releaseDate: game.releaseDate,
        rating: game.rating,
        ratingDesc: game.ratingDesc,
        genres: game.genres,
        playTimeMinutes: game.playTimeMinutes,
        lastPlayed: game.lastPlayed,
        hltb: game.hltb,
        executablePath: game.executablePath,
        launchUri: game.launchUri,
      };

      // 1. Store the full payload ONCE under canonical ID
      vault.data[canonicalId] = meta;

      // 2. Register lightweight string alias pointers (only 10-20 bytes each)
      vault.aliases[canonicalId] = canonicalId;
      vault.aliases[canonicalId.toLowerCase()] = canonicalId;

      const relKey = this.getRelPathKey(game.installDir);
      if (relKey) vault.aliases[`rel:${relKey}`] = canonicalId;

      const folderKey = this.getFolderBase(game.installDir);
      if (folderKey) vault.aliases[`folder:${folderKey}`] = canonicalId;

      const exeKey = this.getExeBase(game.executablePath);
      if (exeKey) vault.aliases[`exe:${exeKey}`] = canonicalId;

      const titleKey = this.normalizeKey(game.title);
      if (titleKey) vault.aliases[`title:${titleKey}`] = canonicalId;

      localStorage.setItem(META_CACHE_KEY, JSON.stringify(vault));
    } catch (e) {
      console.error('Failed to save normalized game meta', e);
    }
  }

  private applyMetaCache(game: Game, vault: NormalizedVault): Game {
    // 1. Resolve canonical ID via alias lookup table
    let canonicalId = vault.aliases[game.id] || vault.aliases[game.id.toLowerCase()];

    if (!canonicalId) {
      const relKey = this.getRelPathKey(game.installDir);
      if (relKey) canonicalId = vault.aliases[`rel:${relKey}`];
    }

    if (!canonicalId) {
      const folderKey = this.getFolderBase(game.installDir);
      if (folderKey) canonicalId = vault.aliases[`folder:${folderKey}`];
    }

    if (!canonicalId) {
      const exeKey = this.getExeBase(game.executablePath);
      if (exeKey) canonicalId = vault.aliases[`exe:${exeKey}`];
    }

    if (!canonicalId) {
      const titleKey = this.normalizeKey(game.title);
      if (titleKey) canonicalId = vault.aliases[`title:${titleKey}`];
    }

    if (!canonicalId) return game;

    const meta = vault.data[canonicalId];
    if (!meta) return game;

    const isBogusGogView = (uri?: string) => Boolean(uri && uri.startsWith('goggalaxy://openGameView'));
    const resolvedExe = meta.executablePath || game.executablePath;
    const resolvedLaunchUri = (meta.launchUri && !isBogusGogView(meta.launchUri))
      ? meta.launchUri
      : (game.launchUri && !isBogusGogView(game.launchUri)
        ? game.launchUri
        : (resolvedExe || game.launchUri));

    return {
      ...game,
      title: meta.title || game.title,
      isFavorite: meta.isFavorite !== undefined ? meta.isFavorite : game.isFavorite,
      coverUrl: meta.coverUrl || game.coverUrl,
      squareCoverUrl: meta.squareCoverUrl || game.squareCoverUrl,
      heroUrl: meta.heroUrl || game.heroUrl,
      logoUrl: meta.logoUrl || game.logoUrl,
      summary: meta.summary || game.summary,
      developer: meta.developer || game.developer,
      publisher: meta.publisher || game.publisher,
      releaseDate: meta.releaseDate || game.releaseDate,
      rating: meta.rating !== undefined ? meta.rating : game.rating,
      ratingDesc: meta.ratingDesc || game.ratingDesc,
      genres: meta.genres && meta.genres.length > 0 ? meta.genres : game.genres,
      playTimeMinutes: Math.max(game.playTimeMinutes, meta.playTimeMinutes ?? 0),
      lastPlayed: meta.lastPlayed || game.lastPlayed,
      hltb: meta.hltb || game.hltb,
      executablePath: resolvedExe,
      launchUri: resolvedLaunchUri,
    };
  }

  // ── Hidden Games ──────────────────────────────────────────────────────────

  public getHiddenGameIds(): string[] {
    try {
      const data = localStorage.getItem(HIDDEN_STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Failed to load hidden games', e);
    }
    return [];
  }

  public hideGame(gameId: string): Game[] {
    try {
      const hidden = new Set(this.getHiddenGameIds());
      hidden.add(gameId);
      localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(Array.from(hidden)));

      const current = this.getSavedGames();
      const updated = current.filter(g => g.id !== gameId);
      this.saveGames(updated);
      return updated;
    } catch (e) {
      console.error('Failed to hide game', e);
      return this.getSavedGames();
    }
  }

  public unhideAllGames(): void {
    try {
      localStorage.removeItem(HIDDEN_STORAGE_KEY);
    } catch (e) {
      console.error('Failed to unhide all games', e);
    }
  }

  public getSavedGames(): Game[] {
    try {
      localStorage.removeItem('allydeck_games_library_v1');
      localStorage.removeItem('allydeck_verified_games_v2');
      localStorage.removeItem('allydeck_verified_games_v3');
      localStorage.removeItem('allydeck_library');

      const hiddenIds = new Set(this.getHiddenGameIds());
      if (this.memoryGames && this.memoryGames.length > 0) {
        return filterRealGamesOnly(this.memoryGames)
          .filter(g => !hiddenIds.has(g.id))
          .map(g => ({ ...g }));
      }

      const data = localStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          const vault = this.getVault();
          let recoveredFromVault = false;
          const withVaultRecovery = filterRealGamesOnly(parsed)
            .filter(g => !hiddenIds.has(g.id))
            .map(g => {
              const vm = vault.data[g.id];
              if (!vm) return g;
              const isBogusGogView = (uri?: string) => Boolean(uri && uri.startsWith('goggalaxy://openGameView'));
              const nextSquare = g.squareCoverUrl || vm.squareCoverUrl;
              const nextCover = g.coverUrl || vm.coverUrl;
              const nextHero = g.heroUrl || vm.heroUrl;
              const nextLogo = g.logoUrl || vm.logoUrl;
              const nextHltb = g.hltb || vm.hltb;
              const nextExe = g.executablePath || vm.executablePath;
              const customLaunch = (g.launchUri && !isBogusGogView(g.launchUri))
                ? g.launchUri
                : (vm.launchUri && !isBogusGogView(vm.launchUri) ? vm.launchUri : undefined);
              const nextLaunchUri = customLaunch || nextExe || g.launchUri;
              if (
                nextSquare !== g.squareCoverUrl ||
                nextCover !== g.coverUrl ||
                nextHero !== g.heroUrl ||
                nextLogo !== g.logoUrl ||
                nextHltb !== g.hltb ||
                nextExe !== g.executablePath ||
                nextLaunchUri !== g.launchUri
              ) {
                recoveredFromVault = true;
                return {
                  ...g,
                  squareCoverUrl: nextSquare,
                  coverUrl: nextCover,
                  heroUrl: nextHero,
                  logoUrl: nextLogo,
                  hltb: nextHltb,
                  executablePath: nextExe,
                  launchUri: nextLaunchUri,
                };
              }
              return g;
            });

          const { games: healedGames, healed } = this.healCrossGameBleed(withVaultRecovery);
          this.memoryGames = healedGames.map(g => ({ ...g }));
          if (healed || recoveredFromVault) {
            this.saveGames(healedGames);
          }
          return healedGames;
        }
      }
    } catch (e) {
      console.error('Failed to load games from storage', e);
    }
    return this.memoryGames ? this.memoryGames.map(g => ({ ...g })) : [];
  }

  public saveGames(games: Game[]): void {
    const clean = filterRealGamesOnly(games);
    this.memoryGames = clean.map(g => ({ ...g }));

    // 1. Always write primary library list first so active games & squareCoverUrl persist
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (e) {
      console.warn('Primary STORAGE_KEY quota tight, freeing space from vault cache first...', e);
      try {
        localStorage.removeItem(META_CACHE_KEY);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (e2) {
        console.error('Failed to save games to primary storage', e2);
      }
    }

    // 2. Seed metadata vault (omitting huge raw base64 strings > 120KB from duplicate vault copy so localStorage stays lean)
    try {
      const vault = this.getVault();
      const compactUrl = (u?: string) => (u && u.startsWith('data:image/') && u.length > 120000 ? undefined : u);

      for (const g of clean) {
        const canonicalId = g.id;
        vault.data[canonicalId] = {
          title: g.title,
          isFavorite: g.isFavorite,
          coverUrl: compactUrl(g.coverUrl) || vault.data[canonicalId]?.coverUrl,
          squareCoverUrl: compactUrl(g.squareCoverUrl) || vault.data[canonicalId]?.squareCoverUrl,
          heroUrl: compactUrl(g.heroUrl) || vault.data[canonicalId]?.heroUrl,
          logoUrl: compactUrl(g.logoUrl) || vault.data[canonicalId]?.logoUrl,
          summary: g.summary,
          developer: g.developer,
          publisher: g.publisher,
          releaseDate: g.releaseDate,
          rating: g.rating,
          ratingDesc: g.ratingDesc,
          genres: g.genres,
          playTimeMinutes: g.playTimeMinutes,
          lastPlayed: g.lastPlayed,
          hltb: g.hltb || vault.data[canonicalId]?.hltb,
          executablePath: g.executablePath || vault.data[canonicalId]?.executablePath,
          launchUri: g.launchUri || vault.data[canonicalId]?.launchUri,
        };
        vault.aliases[canonicalId] = canonicalId;
        vault.aliases[canonicalId.toLowerCase()] = canonicalId;

        const relKey = this.getRelPathKey(g.installDir);
        if (relKey) vault.aliases[`rel:${relKey}`] = canonicalId;

        const folderKey = this.getFolderBase(g.installDir);
        if (folderKey) vault.aliases[`folder:${folderKey}`] = canonicalId;

        const exeKey = this.getExeBase(g.executablePath);
        if (exeKey) vault.aliases[`exe:${exeKey}`] = canonicalId;

        const titleKey = this.normalizeKey(g.title);
        if (titleKey) vault.aliases[`title:${titleKey}`] = canonicalId;
      }

      localStorage.setItem(META_CACHE_KEY, JSON.stringify(vault));
    } catch (e) {
      console.warn('Metadata vault secondary cache skipped due to storage quota', e);
    }
  }

  public async scanAll(settings: ScannerSettings, onProgress?: (status: string) => void): Promise<Game[]> {
    const initialExisting = this.getSavedGames();
    const hiddenIds = new Set(this.getHiddenGameIds());
    let foundGames: Game[] = [];
    let scanSuccess = false;

    onProgress?.('Scanning local verified game libraries and drives...');

    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.games)) {
          foundGames = filterRealGamesOnly(data.games).filter(g => !hiddenIds.has(g.id));
          scanSuccess = true;
        }
      }
    } catch (e) {
      console.warn('Native API scan failed', e);
    }

    // Re-read saved games AFTER the async scan completes so any artwork/metadata
    // uploaded by the user while the scan was running is never overwritten!
    const existing = this.getSavedGames();
    const existingList = existing.length > 0 ? existing : initialExisting;
    const existingMap = new Map(existingList.map(g => [g.id, g]));

    // Safety: if the scan failed to connect or returned an error, preserve existing library!
    if (!scanSuccess && existingList.length > 0) {
      onProgress?.(`Scanner connection issue. Preserved ${existingList.length} existing games.`);
      return existingList;
    }

    // Restore metadata from the permanent vault for ALL found games,
    // including ones that were on a disconnected drive and just came back.
    const vault = this.getVault();
    const merged: Game[] = foundGames.map(game => {
      const old = existingMap.get(game.id);
      const vm = vault.data[game.id];
      // Start from the in-memory saved state if available (highest priority),
      // then fall back to the persistent metadata vault (survives disconnects).
      if (old) {
        const isBogusGogView = (uri?: string) => Boolean(uri && uri.startsWith('goggalaxy://openGameView'));
        const customLaunch = (old.launchUri && !isBogusGogView(old.launchUri))
          ? old.launchUri
          : (vm?.launchUri && !isBogusGogView(vm.launchUri) ? vm.launchUri : undefined);
        const resolvedExe = old.executablePath || vm?.executablePath || game.executablePath;
        const resolvedLaunchUri = customLaunch || game.executablePath || game.launchUri;

        const oldTitleNorm = this.normalizeKey(old.title);
        const gameTitleNorm = this.normalizeKey(game.title);
        const bledFromAnotherGame =
          oldTitleNorm !== gameTitleNorm &&
          (foundGames.some(f => f.id !== game.id && this.normalizeKey(f.title) === oldTitleNorm) ||
            existingList.some(e => e.id !== game.id && Boolean(e.summary && old.summary && e.summary.length > 20 && e.summary === old.summary)));

        if (bledFromAnotherGame) {
          return {
            ...game,
            isFavorite: old.isFavorite,
            playTimeMinutes: Math.max(game.playTimeMinutes, old.playTimeMinutes),
            lastPlayed: old.lastPlayed || game.lastPlayed,
            coverUrl: old.coverUrl || vm?.coverUrl || game.coverUrl,
            squareCoverUrl: old.squareCoverUrl || vm?.squareCoverUrl || game.squareCoverUrl,
            heroUrl: old.heroUrl || vm?.heroUrl || game.heroUrl,
            logoUrl: old.logoUrl || vm?.logoUrl || game.logoUrl,
            hltb: old.hltb || vm?.hltb || game.hltb,
            executablePath: resolvedExe,
            launchUri: resolvedLaunchUri,
          };
        }

        return {
          ...game,
          title: old.title || game.title,
          isFavorite: old.isFavorite,
          playTimeMinutes: Math.max(game.playTimeMinutes, old.playTimeMinutes),
          lastPlayed: old.lastPlayed || game.lastPlayed,
          coverUrl: old.coverUrl || vm?.coverUrl || game.coverUrl,
          squareCoverUrl: old.squareCoverUrl || vm?.squareCoverUrl || game.squareCoverUrl,
          heroUrl: old.heroUrl || vm?.heroUrl || game.heroUrl,
          logoUrl: old.logoUrl || vm?.logoUrl || game.logoUrl,
          summary: old.summary || game.summary,
          developer: old.developer || game.developer,
          publisher: old.publisher || game.publisher,
          releaseDate: old.releaseDate || game.releaseDate,
          rating: old.rating !== undefined ? old.rating : game.rating,
          ratingDesc: old.ratingDesc || game.ratingDesc,
          genres: old.genres && old.genres.length > 0 ? old.genres : game.genres,
          hltb: old.hltb || vm?.hltb || game.hltb,
          executablePath: resolvedExe,
          launchUri: resolvedLaunchUri,
        };
      }
      // Game not in current saved list (e.g. drive was disconnected last scan).
      // Restore from the metadata vault so custom names, favorites, and covers come back.
      return this.applyMetaCache(game, vault);
    });

    const { games: healedMerged } = this.healCrossGameBleed(merged);
    const cleanMerged = filterRealGamesOnly(healedMerged).filter(g => !hiddenIds.has(g.id));
    this.saveGames(cleanMerged);
    onProgress?.(`Scan complete. Loaded ${cleanMerged.length} verified games from host system.`);
    return cleanMerged;
  }

  public updateGame(updatedGame: Game): Game[] {
    // Persist to the metadata vault so changes survive drive disconnects.
    this.saveGameMeta(updatedGame);
    const games = this.getSavedGames();
    const index = games.findIndex(g => g.id === updatedGame.id);
    if (index >= 0) {
      games[index] = updatedGame;
    } else {
      games.push(updatedGame);
    }
    this.saveGames(games);
    return games;
  }

  public toggleFavorite(gameId: string): Game[] {
    const games = this.getSavedGames();
    const game = games.find(g => g.id === gameId);
    if (game) {
      game.isFavorite = !game.isFavorite;
      // Persist favorite state to vault so it survives drive disconnects.
      this.saveGameMeta(game);
      this.saveGames(games);
    }
    return games;
  }

  public recordPlaySession(gameId: string, minutesPlayed: number = 1): Game[] {
    const games = this.getSavedGames();
    const game = games.find(g => g.id === gameId);
    if (game) {
      if (minutesPlayed > 0) {
        game.playTimeMinutes += minutesPlayed;
      }
      game.lastPlayed = Date.now();
      // Persist playtime to vault so it survives drive disconnects.
      this.saveGameMeta(game);
      this.saveGames(games);
    }
    return games;
  }

  public addManualGame(filePath: string): Game {
    const inferredTitle = inferGameTitleFromPath(filePath);
    const cleanPath = filePath.replace(/\\/g, '/');
    const lastSlash = cleanPath.lastIndexOf('/');
    const folder = lastSlash >= 0 ? cleanPath.substring(0, lastSlash) : '';

    const newGame: Game = {
      id: `manual_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: inferredTitle,
      source: 'sideload',
      executablePath: filePath,
      installDir: folder ? folder.replace(/\//g, '\\') : undefined,
      launchUri: filePath,
      playTimeMinutes: 0,
      isFavorite: false,
      isHidden: false,
    };

    // Remove from hidden games list if it was previously there
    try {
      const hidden = new Set(this.getHiddenGameIds());
      if (hidden.has(newGame.id)) {
        hidden.delete(newGame.id);
        localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(Array.from(hidden)));
      }
    } catch {}

    const games = this.getSavedGames();
    games.unshift(newGame); // Put at front of library
    this.saveGames(games);
    return newGame;
  }

  public removeGame(gameId: string): Game[] {
    try {
      const vault = this.getVault();
      if (vault.data[gameId]) {
        delete vault.data[gameId];
        localStorage.setItem(META_CACHE_KEY, JSON.stringify(vault));
      }
    } catch {}
    return this.hideGame(gameId);
  }

  public clearAll(): void {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('allydeck_games_library_v1');
    localStorage.removeItem('allydeck_verified_games_v2');
    localStorage.removeItem('allydeck_library');
  }
}

export const libraryManager = new LibraryManager();
