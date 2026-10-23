import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync, spawn } from 'child_process';
import { Game } from '../types';
import { resolveMultiSourceMetadata } from './metadataProviders';

export interface SystemDrive {
  root: string;
  driveLetter: string;
  freeGB?: number;
  usedGB?: number;
}

// Non-game utility software blacklist (exact utility names, mod managers, office, system, dev repos, cloud drives)
const UTILITY_BLACKLIST = new Set([
  'program files', 'program files (x86)', 'windows', 'system32', 'syswow64',
  'appdata', 'system volume information', '$recycle.bin', 'recovery', 'perflogs',
  'programdata', 'common files', 'msocache', 'config.msi', 'users',
  'playnite', 'playnitefse', 'playnitefse_app', 'playnitefse_installer', 'playnitefse app', 'playnitefse installer',
  'stabilitymatrix', 'uesaveeditor', 'saveeditor', 'modorganizer',
  'vortex', 'cheatengine', 'fluffy', 'weimod', 'trainer', 'dxsetup', 'reshade',
  'blender', 'blender addons', 'biglybt', 'bittorrent', 'utorrent', 'qbittorrent', 'transmission',
  'chrome', 'firefox', 'vlc', 'obs', 'discord', 'spotify', 'slack', 'zoom', 'teams',
  'visual studio', 'vscode', 'notepad', 'calculator', '7-zip', 'winrar',
  'msi afterburner', 'hwinfo', 'cpu-z', 'gpu-z', 'onedrive', 'dropbox',
  'google drive', 'my drive', 'gdrive', 'icloud', 'calibre', 'geist_mono', 'fonts',
  'office', 'excel', 'word', 'powerpoint', 'outlook', 'acrobat', 'adobe',
  'powershell', 'terminal', 'docker', 'virtualbox', 'vmware', 'anydesk', 'teamviewer',
  'wallpaper engine', 'wallpaper-engine', 'claude', 'claude code', 'claude-code',
  'claude-code-main', 'claude code main', 'node_modules', 'github', 'git', 'tmp', 'temp'
]);

// Generic container words that should never be treated as game titles on their own
const CONTAINER_TITLES = new Set([
  'games', 'pc games', 'my games', 'steamlibrary', 'epic games', 'roms', 
  'installed games', 'game', 'binaries', 'win64', 'win32', 'content', 'launcher', 'bin',
  'my drive', 'google drive', 'onedrive', 'dropbox', 'drives', 'drive'
]);

export function isNonGameSoftware(title: string, filePath: string = ''): boolean {
  const t = title.toLowerCase().trim();
  const folderBase = filePath ? path.basename(filePath).toLowerCase().trim() : '';

  // 1. Is this a container name itself? (e.g. D:\Games, D:\SteamLibrary, G:\My Drive)
  if (CONTAINER_TITLES.has(t) || CONTAINER_TITLES.has(folderBase)) {
    return true;
  }

  // 2. Exact match with blacklisted tools, repos, or cloud drives
  if (UTILITY_BLACKLIST.has(t) || UTILITY_BLACKLIST.has(folderBase)) {
    return true;
  }

  // 3. Developer repo patterns (e.g. *-main, *-master, *-dev, claude-*, etc.)
  if (folderBase.endsWith('-main') || folderBase.endsWith('-master') || folderBase.endsWith('-dev') ||
      folderBase.startsWith('claude-') || folderBase.startsWith('claude_') ||
      t.startsWith('claude code') || t.startsWith('claude-code') || t === 'my drive') {
    return true;
  }

  for (const b of Array.from(UTILITY_BLACKLIST)) {
    if (folderBase.startsWith(`${b}-`) || folderBase.startsWith(`${b}_`)) {
      return true;
    }
  }

  return false;
}

export interface GameMetadata {
  coverUrl?: string;
  heroUrl?: string;
  logoUrl?: string;
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  genres?: string[];
  summary?: string;
  rating?: number;
  ratingDesc?: string;
}

const artworkCache = new Map<string, GameMetadata>();

/**
 * Searches public game artwork databases (Steam, GOG, Epic) to fetch high-res vertical covers, hero banners, logos, and full game details
 */
export async function resolveGameArtwork(title: string): Promise<GameMetadata> {
  const cacheKey = title.toLowerCase().trim();
  if (artworkCache.has(cacheKey)) {
    return artworkCache.get(cacheKey)!;
  }

  return new Promise((resolve) => {
    let resolved = false;
    const finish = (meta: GameMetadata) => {
      if (resolved) return;
      resolved = true;
      clearTimeout(timer);
      if (meta && (meta.coverUrl || meta.developer || meta.summary)) {
        artworkCache.set(cacheKey, meta);
      }
      resolve(meta);
    };

    const timer = setTimeout(() => {
      finish({});
    }, 4500);

    resolveMultiSourceMetadata(title)
      .then((res) => {
        if (res) {
          finish({
            coverUrl: res.coverUrl,
            heroUrl: res.heroUrl,
            logoUrl: res.logoUrl,
            developer: res.developer,
            publisher: res.publisher || res.developer,
            releaseDate: res.releaseDate,
            genres: res.genres,
            summary: res.summary,
            rating: res.rating,
            ratingDesc: res.ratingDesc,
          });
        } else {
          finish({});
        }
      })
      .catch(() => finish({}));
  });
}

/**
 * Returns all mounted drives on the Windows PC
 */
export function getMountedDrives(): SystemDrive[] {
  try {
    const output = execSync('powershell -NoProfile -Command "Get-PSDrive -PSProvider FileSystem | Select-Object Root, Free, Used | ConvertTo-Json -Compress"', {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    if (!output.trim()) return [];
    const parsed = JSON.parse(output);
    const list = Array.isArray(parsed) ? parsed : [parsed];

    return list.map((item: any) => {
      const root = item.Root || '';
      return {
        root: root,
        driveLetter: root.replace(':\\', '').replace(':', ''),
        freeGB: item.Free ? Math.round(item.Free / (1024 * 1024 * 1024) * 10) / 10 : undefined,
        usedGB: item.Used ? Math.round(item.Used / (1024 * 1024 * 1024) * 10) / 10 : undefined,
      };
    }).filter(d => d.root && fs.existsSync(d.root));
  } catch (e) {
    const drives: SystemDrive[] = [];
    for (let c = 67; c <= 90; c++) {
      const letter = String.fromCharCode(c);
      const rootPath = `${letter}:\\`;
      if (fs.existsSync(rootPath)) {
        drives.push({ root: rootPath, driveLetter: letter });
      }
    }
    return drives;
  }
}

/**
 * Playnite-grade VDF parser for Steam libraryfolders and manifests
 */
function parseVdfContent(content: string): Record<string, any> {
  const root: Record<string, any> = {};
  const stack: Record<string, any>[] = [root];
  const lines = content.split('\n');

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('//')) continue;

    if (line === '{') {
      // Enter object
    } else if (line === '}') {
      if (stack.length > 1) stack.pop();
    } else {
      const matches = line.match(/"([^"]+)"\s+"([^"]*)"/);
      if (matches) {
        const current = stack[stack.length - 1];
        current[matches[1]] = unescapeVdfPath(matches[2]);
      } else {
        const objMatch = line.match(/"([^"]+)"/);
        if (objMatch) {
          const key = objMatch[1];
          const newObj: Record<string, any> = {};
          const current = stack[stack.length - 1];
          current[key] = newObj;
          stack.push(newObj);
        }
      }
    }
  }

  return root;
}

/** Steam VDF stores Windows paths with escaped backslashes (`D:\\SteamLibrary`). */
function unescapeVdfPath(raw: string): string {
  let p = String(raw || '').trim().replace(/\//g, '\\');
  while (p.includes('\\\\')) {
    p = p.replace(/\\\\/g, '\\');
  }
  return path.normalize(p);
}

function resolveSteamappsDir(libraryRootOrSteamapps: string): string | null {
  const root = unescapeVdfPath(libraryRootOrSteamapps);
  if (!root || !fs.existsSync(root)) return null;

  // 1. Is this already a steamapps folder?
  if (root.toLowerCase().endsWith(`${path.sep}steamapps`) || root.toLowerCase().endsWith('steamapps')) {
    return root;
  }

  // 2. Direct child steamapps?
  const sa = path.join(root, 'steamapps');
  if (fs.existsSync(sa)) return sa;

  // 3. Child SteamLibrary/steamapps or Steam/steamapps?
  for (const sub of ['SteamLibrary\\steamapps', 'Steam\\steamapps', 'Games\\Steam\\steamapps', 'Games\\SteamLibrary\\steamapps']) {
    const candidate = path.join(root, sub);
    if (fs.existsSync(candidate)) return candidate;
  }

  // 4. Does the folder directly contain appmanifest files (.acf or .vdf)?
  try {
    const files = fs.readdirSync(root);
    if (files.some(f => {
      const l = f.toLowerCase();
      return l.startsWith('appmanifest_') && (l.endsWith('.acf') || l.endsWith('.vdf'));
    })) {
      return root;
    }
  } catch {}

  return null;
}

function extractLibraryPathsFromVdf(vdfPath: string): string[] {
  if (!fs.existsSync(vdfPath)) return [];
  try {
    const text = fs.readFileSync(vdfPath, 'utf-8');
    const paths: string[] = [];
    // Modern format: "path" "D:\\SteamLibrary"
    const reModern = /"path"\s+"([^"]+)"/gi;
    let match: RegExpExecArray | null;
    while ((match = reModern.exec(text)) !== null) {
      paths.push(unescapeVdfPath(match[1]));
    }
    // Legacy format: "1" "D:\\SteamLibrary"
    const reLegacy = /"\d+"\s+"([A-Za-z]:\\[^"]+)"/gi;
    while ((match = reLegacy.exec(text)) !== null) {
      paths.push(unescapeVdfPath(match[1]));
    }
    return paths;
  } catch {
    return [];
  }
}

function addSteamLibrary(target: Set<string>, candidate: string): void {
  const sa = resolveSteamappsDir(candidate);
  if (sa) target.add(path.normalize(sa));
}

/**
 * Real Steam Scanner (Playnite Architecture):
 * Finds the main Steam install via Registry & known paths,
 * parses libraryfolders.vdf across all secondary drives (D:\, E:\, F:\, etc.),
 * and reads all appmanifest_*.acf / .vdf manifests.
 */
export function scanRealSteamGames(customPaths: string[] = []): Game[] {
  const games: Game[] = [];
  const libraryFolders: Set<string> = new Set();
  const steamRoots: string[] = [];

  try {
    const regOutput = execSync('reg query "HKCU\\Software\\Valve\\Steam" /v SteamPath', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] });
    const match = regOutput.match(/SteamPath\s+REG_SZ\s+(.*)/i);
    if (match && match[1]) {
      steamRoots.push(unescapeVdfPath(match[1]));
    }
  } catch {}

  try {
    const regOutput = execSync('reg query "HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam" /v InstallPath', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'ignore'] });
    const match = regOutput.match(/InstallPath\s+REG_SZ\s+(.*)/i);
    if (match && match[1]) {
      steamRoots.push(unescapeVdfPath(match[1]));
    }
  } catch {}

  // Common default install paths fallback
  for (const defPath of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam', 'D:\\Steam', 'E:\\Steam', 'F:\\Steam', 'G:\\Steam']) {
    if (fs.existsSync(defPath) && !steamRoots.includes(defPath)) {
      steamRoots.push(defPath);
    }
  }

  for (const steamPath of steamRoots) {
    if (!steamPath || !fs.existsSync(steamPath)) continue;
    addSteamLibrary(libraryFolders, steamPath);

    // Steam keeps library lists in both locations depending on version
    for (const rel of ['steamapps\\libraryfolders.vdf', 'config\\libraryfolders.vdf', 'libraryfolders.vdf']) {
      for (const libPath of extractLibraryPathsFromVdf(path.join(steamPath, rel))) {
        addSteamLibrary(libraryFolders, libPath);
      }
    }
  }

  // Also discover SteamLibrary folders and libraryfolders.vdf on currently mounted drives (Ally SD / second SSD)
  try {
    for (const drive of getMountedDrives()) {
      for (const name of ['SteamLibrary', 'Steam', 'steamapps', 'Games\\Steam', 'Games\\SteamLibrary', 'SteamLibrary\\steamapps']) {
        const fullDir = path.join(drive.root, name);
        addSteamLibrary(libraryFolders, fullDir);

        // Check for libraryfolders.vdf directly in drive library folders
        for (const vdfName of ['libraryfolders.vdf', 'steamapps\\libraryfolders.vdf']) {
          const vdfPath = path.join(fullDir, vdfName);
          for (const libPath of extractLibraryPathsFromVdf(vdfPath)) {
            addSteamLibrary(libraryFolders, libPath);
          }
        }
      }
    }
  } catch {}

  for (const p of customPaths) {
    if (p) {
      addSteamLibrary(libraryFolders, p);
      for (const vdfName of ['libraryfolders.vdf', 'steamapps\\libraryfolders.vdf']) {
        for (const libPath of extractLibraryPathsFromVdf(path.join(p, vdfName))) {
          addSteamLibrary(libraryFolders, libPath);
        }
      }
    }
  }

  const seenAppIds = new Set<string>();

  for (const saPath of Array.from(libraryFolders)) {
    if (!fs.existsSync(saPath)) continue;

    try {
      const files = fs.readdirSync(saPath);
      // Playnite matches appmanifest_*.acf and appmanifest_*.vdf
      const manifestFiles = files.filter((f) => {
        const lower = f.toLowerCase();
        return lower.startsWith('appmanifest_') && (lower.endsWith('.acf') || lower.endsWith('.vdf'));
      });

      for (const mf of manifestFiles) {
        try {
          const manifestContent = fs.readFileSync(path.join(saPath, mf), 'utf-8');
          const parsed = parseVdfContent(manifestContent);
          const appState = parsed.AppState || parsed;

          const fallbackAppId = mf.replace(/appmanifest_/i, '').replace(/\.(acf|vdf)$/i, '');
          const appId = String(appState.appid || appState.AppId || appState.appId || fallbackAppId || '').trim();
          const name = String(appState.name || appState.Name || appState.title || '').trim();
          const installdir = String(appState.installdir || appState.InstallDir || '').trim();

          // Skip Steamworks common redistributables, tools, and empty manifests
          if (!appId || !name || appId === '228980' || appId === '1070560' || appId === '250820' || appId === '1391110' || appId === '241100') continue;
          if (seenAppIds.has(appId)) continue;
          if (!isSteamFullyInstalled(appState)) continue;

          const commonDir = path.join(saPath, 'common', installdir || '');

          seenAppIds.add(appId);
          games.push({
            id: `steam_${appId}`,
            title: name,
            source: 'steam',
            appId,
            installDir: (installdir && fs.existsSync(commonDir)) ? commonDir : saPath,
            launchUri: `steam://rungameid/${appId}`,
            coverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
            heroUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`,
            logoUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/logo.png`,
            playTimeMinutes: 0,
            isFavorite: false,
            isHidden: false,
            tags: ['Steam'],
          });
        } catch {}
      }
    } catch {}
  }

  return games;
}

/**
 * Real Epic Games Scanner (Playnite Architecture):
 * Parses manifests in ProgramData/Epic/EpicGamesLauncher/Data/Manifests across all drives
 */
export async function scanRealEpicGames(customPaths: string[] = []): Promise<Game[]> {
  const games: Game[] = [];
  const manifestDirs: string[] = [
    'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests',
  ];

  try {
    for (const d of getMountedDrives()) {
      const p = path.join(d.root, 'ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests');
      if (fs.existsSync(p) && !manifestDirs.includes(p)) manifestDirs.push(p);
    }
  } catch {}

  for (const cp of customPaths) {
    if (cp) {
      const p = path.join(cp, 'EpicGamesLauncher\\Data\\Manifests');
      if (fs.existsSync(p) && !manifestDirs.includes(p)) manifestDirs.push(p);
    }
  }

  const seenAppNames = new Set<string>();

  for (const manifestDir of manifestDirs) {
    if (!fs.existsSync(manifestDir)) continue;

    try {
      const files = fs.readdirSync(manifestDir);
      const itemFiles = files.filter(f => f.toLowerCase().endsWith('.item'));

      for (const itemFile of itemFiles) {
        try {
          const content = fs.readFileSync(path.join(manifestDir, itemFile), 'utf-8');
          const json = JSON.parse(content);

          const title = json.DisplayName || json.AppName;
          const installLoc = json.InstallLocation;
          const launchExe = json.LaunchExecutable;
          const appName = json.AppName;

          if (!title || !installLoc) continue;
          if (seenAppNames.has(appName || title)) continue;
          // Skip Epic internal tools
          if (appName && (appName.startsWith('UnrealEngine') || appName.startsWith('EpicOnlineServices') || appName.startsWith('Vault'))) continue;

          seenAppNames.add(appName || title);
          const fullExe = launchExe ? path.join(installLoc, launchExe) : undefined;
          const art = await resolveGameArtwork(title);

          games.push({
            id: `epic_${appName || encodeURIComponent(title)}`,
            title: title,
            source: 'epic',
            appId: appName,
            installDir: installLoc,
            executablePath: (fullExe && fs.existsSync(fullExe)) ? fullExe : undefined,
            launchUri: `com.epicgames.launcher://apps/${appName}?action=launch&silent=true`,
            coverUrl: art.coverUrl,
            heroUrl: art.heroUrl,
            logoUrl: art.logoUrl,
            developer: art.developer,
            publisher: art.publisher,
            releaseDate: art.releaseDate,
            genres: art.genres,
            summary: art.summary,
            rating: art.rating,
            playTimeMinutes: 0,
            isFavorite: false,
            isHidden: false,
            tags: ['Epic Games'],
          });
        } catch {}
      }
    } catch {}
  }

  return games;
}

/**
 * Real GOG Galaxy & GOG Games Scanner (Playnite Architecture):
 * 1. Checks Windows Registry (HKLM/HKCU GOG.com\Games keys)
 * 2. Scans all mounted drives and custom folders for goggame-*.info descriptors
 */
export async function scanRealGOGGames(customPaths: string[] = []): Promise<Game[]> {
  const games: Game[] = [];
  const seenGameIds = new Set<string>();

  // 1. Registry Scanner
  const regKeys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games',
    'HKLM\\SOFTWARE\\GOG.com\\Games',
    'HKCU\\Software\\GOG.com\\Games',
  ];

  for (const regKey of regKeys) {
    try {
      const output = execSync(`reg query "${regKey}" /s`, {
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });

      const sections = output.split(/\r?\n\r?\n/);
      for (const sec of sections) {
        if (!sec.trim()) continue;
        const gameIdMatch = sec.match(/\\GOG\.com\\Games\\([^\r\n\\]+)/i);
        const nameMatch = sec.match(/(?:gameName|GameName)\s+REG_SZ\s+(.*)/i);
        const pathMatch = sec.match(/(?:path|PATH|InstallPath)\s+REG_SZ\s+(.*)/i);
        const exeMatch = sec.match(/(?:exe|EXE|launchCommand)\s+REG_SZ\s+(.*)/i);

        const gameId = (gameIdMatch?.[1] || '').trim();
        const gameName = (nameMatch?.[1] || '').trim();
        const installPath = (pathMatch?.[1] || '').trim();
        const exe = (exeMatch?.[1] || '').trim();

        if (gameId && gameName && installPath && fs.existsSync(installPath)) {
          if (seenGameIds.has(gameId)) continue;
          seenGameIds.add(gameId);

          const fullExe = exe ? (path.isAbsolute(exe) ? exe : path.join(installPath, exe)) : '';
          const resolvedExe = fullExe && fs.existsSync(fullExe) ? fullExe : undefined;
          const art = await resolveGameArtwork(gameName);

          games.push({
            id: `gog_${gameId}`,
            title: gameName,
            source: 'gog',
            appId: gameId,
            installDir: installPath,
            executablePath: resolvedExe,
            launchUri: resolvedExe || `goggalaxy://openGameView/${gameId}`,
            coverUrl: art.coverUrl,
            heroUrl: art.heroUrl,
            logoUrl: art.logoUrl,
            developer: art.developer,
            publisher: art.publisher,
            releaseDate: art.releaseDate,
            genres: art.genres,
            summary: art.summary,
            rating: art.rating,
            playTimeMinutes: 0,
            isFavorite: false,
            isHidden: false,
            tags: ['GOG'],
          });
        }
      }
    } catch {}
  }

  // 2. Scan all drives for goggame-*.info files
  const searchRoots: string[] = [];
  try {
    for (const d of getMountedDrives()) {
      for (const sub of ['GOG Games', 'GOG Galaxy\\Games', 'Games\\GOG', 'GOG', 'Games']) {
        const p = path.join(d.root, sub);
        if (fs.existsSync(p)) searchRoots.push(p);
      }
    }
  } catch {}

  for (const cp of customPaths) {
    if (cp && fs.existsSync(cp) && !searchRoots.includes(cp)) {
      searchRoots.push(cp);
    }
  }

  for (const rootDir of searchRoots) {
    try {
      const items = fs.readdirSync(rootDir, { withFileTypes: true });
      for (const item of items) {
        if (!item.isDirectory()) continue;
        const gameDir = path.join(rootDir, item.name);
        try {
          const gameFiles = fs.readdirSync(gameDir);
          const infoFile = gameFiles.find(f => f.toLowerCase().startsWith('goggame-') && f.toLowerCase().endsWith('.info'));
          if (infoFile) {
            const infoContent = fs.readFileSync(path.join(gameDir, infoFile), 'utf-8');
            const infoJson = JSON.parse(infoContent);
            const gameId = String(infoJson.gameId || infoJson.rootGameId || item.name);
            const gameName = String(infoJson.name || item.name.replace(/[_\-.]+/g, ' ')).trim();

            if (seenGameIds.has(gameId)) continue;
            seenGameIds.add(gameId);

            let primaryExe: string | undefined = undefined;
            if (Array.isArray(infoJson.playTasks)) {
              const primaryTask = infoJson.playTasks.find((t: any) => t.isPrimary && t.type === 'FileTask') || infoJson.playTasks[0];
              if (primaryTask && primaryTask.path) {
                const target = path.join(gameDir, primaryTask.path);
                if (fs.existsSync(target)) primaryExe = target;
              }
            }

            const art = await resolveGameArtwork(gameName);

            games.push({
              id: `gog_${gameId}`,
              title: gameName,
              source: 'gog',
              appId: gameId,
              installDir: gameDir,
              executablePath: primaryExe,
              launchUri: primaryExe || `goggalaxy://openGameView/${gameId}`,
              coverUrl: art.coverUrl,
              heroUrl: art.heroUrl,
              logoUrl: art.logoUrl,
              developer: art.developer,
              publisher: art.publisher,
              releaseDate: art.releaseDate,
              genres: art.genres,
              summary: art.summary,
              rating: art.rating,
              playTimeMinutes: 0,
              isFavorite: false,
              isHidden: false,
              tags: ['GOG'],
            });
          }
        } catch {}
      }
    } catch {}
  }

  return games;
}

/**
 * Real Xbox / Game Pass Scanner: Scans dedicated XboxGames folders for verified titles
 */
export async function scanRealXboxGames(): Promise<Game[]> {
  const games: Game[] = [];
  const xboxDirs = ['C:\\XboxGames', 'D:\\XboxGames', 'E:\\XboxGames', 'F:\\XboxGames', 'G:\\XboxGames'];

  for (const xDir of xboxDirs) {
    if (!fs.existsSync(xDir)) continue;

    try {
      const items = fs.readdirSync(xDir, { withFileTypes: true });
      for (const item of items) {
        if (!item.isDirectory()) continue;
        const gameFolder = path.join(xDir, item.name);
        const contentFolder = path.join(gameFolder, 'Content');
        const searchDir = fs.existsSync(contentFolder) ? contentFolder : gameFolder;

        const files = fs.readdirSync(searchDir);
        const gameExe = files.find(f => f.toLowerCase().endsWith('.exe') && !f.toLowerCase().includes('unins') && !f.toLowerCase().includes('crash'));
        if (gameExe) {
          const title = item.name.replace(/[_\-.]+/g, ' ').trim();
          if (isNonGameSoftware(title, gameFolder)) continue;

          const exePath = path.join(searchDir, gameExe);
          const art = await resolveGameArtwork(title);

          games.push({
            id: `xbox_${encodeURIComponent(gameFolder)}`,
            title: title,
            source: 'xbox',
            installDir: gameFolder,
            executablePath: exePath,
            launchUri: `file:///${exePath.replace(/\\/g, '/')}`,
            coverUrl: art.coverUrl,
            heroUrl: art.heroUrl,
            logoUrl: art.logoUrl,
            developer: art.developer,
            publisher: art.publisher,
            releaseDate: art.releaseDate,
            genres: art.genres,
            summary: art.summary,
            rating: art.rating,
            playTimeMinutes: 0,
            isFavorite: false,
            isHidden: false,
            tags: ['Game Pass'],
          });
        }
      }
    } catch {}
  }

  return games;
}

const EXECUTABLE_BLACKLIST = [
  'unins', 'setup', 'dxsetup', 'vcredist', 'dotnet', 'oalinst', 'directx',
  'crashpad', 'crashreport', 'crashhandler', 'unitycrashhandler', 'epicgames',
  'socialclub', 'easyanticheat', 'battleye', 'dowser', 'saveeditor', 'matrix',
  'playnite', 'patcher', 'updater', 'launcher_helper', 'helper', 'cef',
  'webview', 'd3d11', 'd3d12', 'steam_api', 'gog', 'redist', 'benchmark',
  'dedicated', 'server', 'config', 'install', 'repair'
];

interface ScoredExecutable {
  path: string;
  score: number;
}

/**
 * Playnite-grade Recursive Binary Discovery with Scoring
 */
export function findBestGameExecutable(gameDir: string, maxDepth: number = 3): string | null {
  const folderName = path.basename(gameDir).toLowerCase().replace(/[^a-z0-9]/g, '');
  const candidates: ScoredExecutable[] = [];

  function scanFolder(currentDir: string, currentDepth: number) {
    if (currentDepth > maxDepth) return;
    try {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        const nameLower = entry.name.toLowerCase();

        if (entry.isDirectory()) {
          if (nameLower.startsWith('.') || nameLower.startsWith('$') || 
              nameLower === '_commonredist' || nameLower === 'redist' ||
              nameLower === 'directx' || nameLower === 'support' ||
              nameLower === 'installers' || nameLower === 'crashpad') {
            continue;
          }
          scanFolder(fullPath, currentDepth + 1);
        } else if (entry.isFile() && nameLower.endsWith('.exe')) {
          const isBlacklisted = EXECUTABLE_BLACKLIST.some(b => nameLower.includes(b));
          if (isBlacklisted) continue;

          let score = 10;
          const cleanName = nameLower.replace(/\.exe$/, '').replace(/[^a-z0-9]/g, '');

          // 1. Matches game folder or title (+150)
          if (cleanName.includes(folderName) || folderName.includes(cleanName)) {
            score += 150;
          }
          // 2. Shipping binary (+100)
          if (nameLower.includes('shipping')) {
            score += 100;
          }
          // 3. Game/Play keywords (+60)
          if (nameLower.includes('game') || nameLower.includes('start') || nameLower.includes('play')) {
            score += 60;
          }
          // 4. In a standard Binaries/Win64 or bin folder (+80)
          const dirLower = currentDir.toLowerCase();
          if (dirLower.includes('binaries\\win64') || dirLower.includes('bin/win64') || dirLower.includes('bin\\x64')) {
            score += 80;
          } else if (dirLower.includes('bin') || dirLower.includes('binaries')) {
            score += 40;
          }
          // 5. Prefer root level or depth 1-2
          if (currentDepth === 0) score += 30;
          else if (currentDepth === 1) score += 20;

          // 6. File size check (> 10MB = +40)
          try {
            const stat = fs.statSync(fullPath);
            if (stat.size > 10 * 1024 * 1024) score += 40;
            else if (stat.size > 2 * 1024 * 1024) score += 20;
          } catch {}

          candidates.push({ path: fullPath, score });
        }
      }
    } catch {}
  }

  scanFolder(gameDir, 0);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].path;
}

/**
 * Real Recursive Directory Scanner: Steps into container folders and strictly returns verified game titles with rich metadata
 */
export async function scanRealDirectoryGames(
  directories: string[] = [],
  _extensions: string[] = ['.exe', '.iso', '.chd', '.nsp', '.xci'],
  _maxDepth: number = 3
): Promise<Game[]> {
  const games: Game[] = [];
  const seenTitles = new Set<string>();

  const CONTAINER_FOLDER_NAMES = ['games', 'my games', 'pc games', 'gog games', 'steamlibrary', 'epic games', 'roms', 'installed games'];

  const processFolder = async (folderPath: string) => {
    if (!fs.existsSync(folderPath)) return;

    const folderName = path.basename(folderPath);
    const folderNameLower = folderName.toLowerCase().trim();

    // If folder is a general container folder (e.g. D:\Games or D:\SteamLibrary or Drive root), step inside it!
    if (CONTAINER_FOLDER_NAMES.includes(folderNameLower) || folderPath.length <= 3 || !folderName || folderPath.endsWith(':\\')) {
      try {
        const subItems = fs.readdirSync(folderPath, { withFileTypes: true });
        for (const sub of subItems) {
          if (sub.isDirectory()) {
            await processFolder(path.join(folderPath, sub.name));
          }
        }
      } catch {}
      return;
    }

    // Skip system directories, Program Files, tools, hidden folders
    if (folderName.startsWith('$') || folderName.startsWith('.') || 
        folderNameLower.startsWith('program files') || folderNameLower === 'windows' ||
        folderNameLower === 'users' || folderNameLower === 'appdata' ||
        isNonGameSoftware(folderName, folderPath)) {
      return;
    }

    // Check if this folder contains a game executable
    const exePath = findBestGameExecutable(folderPath);
    if (!exePath || !fs.existsSync(exePath)) {
      return;
    }

    const rawTitle = folderName || path.basename(exePath, path.extname(exePath));
    const title = rawTitle.replace(/_ElAmigos.*/i, '').replace(/[_\-.]+/g, ' ').trim();
    if (!title || seenTitles.has(title.toLowerCase()) || isNonGameSoftware(title, folderPath)) {
      return;
    }

    seenTitles.add(title.toLowerCase());

    const art = await resolveGameArtwork(title);

    games.push({
      id: `game_${encodeURIComponent(folderPath)}`,
      title: title,
      source: 'sideload',
      installDir: folderPath,
      executablePath: exePath,
      launchUri: `file:///${exePath.replace(/\\/g, '/')}`,
      coverUrl: art.coverUrl,
      heroUrl: art.heroUrl,
      logoUrl: art.logoUrl,
      developer: art.developer,
      publisher: art.publisher,
      releaseDate: art.releaseDate,
      genres: art.genres,
      summary: art.summary,
      rating: art.rating,
      ratingDesc: art.ratingDesc,
      playTimeMinutes: 0,
      isFavorite: false,
      isHidden: false,
      tags: ['PC Game'],
    });
  };

  for (const rootDir of directories) {
    if (!fs.existsSync(rootDir)) continue;
    await processFolder(rootDir);
  }

  return games;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isPidAlive(pid?: number): boolean {
  if (!pid || !Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Playnite-style Steam state checking: accepts installed games across all update/preload flags */
function isSteamFullyInstalled(appState: Record<string, any>): boolean {
  const raw = appState.StateFlags ?? appState.stateflags ?? appState.Stateflags;
  if (raw === undefined || raw === null || raw === '') return true;
  const flags = Number(raw);
  if (!Number.isFinite(flags)) return true;
  // Non-zero flags or presence of downloaded size indicates installed title
  if (flags === 0) {
    const size = Number(appState.SizeOnDisk ?? appState.sizeondisk ?? appState.BytesDownloaded ?? 0);
    return size > 0;
  }
  return true;
}

function resolveSteamExe(): string | null {
  const candidates: string[] = [];
  try {
    const regOutput = execSync('reg query "HKCU\\Software\\Valve\\Steam" /v SteamPath', {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const match = regOutput.match(/SteamPath\s+REG_SZ\s+(.*)/i);
    if (match?.[1]) candidates.push(path.join(unescapeVdfPath(match[1]), 'steam.exe'));
  } catch {}
  try {
    const regOutput = execSync('reg query "HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam" /v InstallPath', {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const match = regOutput.match(/InstallPath\s+REG_SZ\s+(.*)/i);
    if (match?.[1]) candidates.push(path.join(unescapeVdfPath(match[1]), 'steam.exe'));
  } catch {}
  candidates.push('C:\\Program Files (x86)\\Steam\\steam.exe', 'C:\\Program Files\\Steam\\steam.exe');
  for (const exe of candidates) {
    if (exe && fs.existsSync(exe)) return exe;
  }
  return null;
}

function isProcessElevated(): boolean {
  try {
    execSync('net session', { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function parseSteamAppId(launchUri: string): string | null {
  const m = launchUri.match(/^steam:\/\/(?:rungameid|run|launch)\/(\d+)/i);
  return m?.[1] || null;
}

/**
 * Playnite SteamPlayController equivalent:
 *   steam.exe -silent "steam://rungameid/{id}"
 * AllyDeck is often elevated — spawn via explorer helper so Steam stays user-level.
 */
function launchSteamLikePlaynite(appId: string): void {
  const steamExe = resolveSteamExe();
  const uri = `steam://rungameid/${appId}`;

  if (!steamExe) {
    spawn('explorer.exe', [uri], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return;
  }

  if (!isProcessElevated()) {
    spawn(steamExe, ['-silent', uri], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    return;
  }

  // De-elevate: explorer runs the helper at medium integrity (same outcome as Playnite)
  const batPath = path.join(os.tmpdir(), `allydeck-steam-${appId}.cmd`);
  const bat = [
    '@echo off',
    `start "" "${steamExe}" -silent "${uri}"`,
    `del "%~f0"`,
    '',
  ].join('\r\n');
  fs.writeFileSync(batPath, bat, 'utf8');
  spawn('explorer.exe', [batPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** Playnite-style folder tracking: any process whose image path is under installDir. */
export function isDirectoryProcessActive(dir?: string): boolean {
  if (!dir) return false;
  const normalized = path.normalize(dir).toLowerCase();
  if (normalized.length < 4) return false;
  const escaped = normalized.replace(/'/g, "''");
  try {
    const out = execSync(
      `powershell -NoProfile -Command "$d='${escaped}'; $n=0; Get-Process -ErrorAction SilentlyContinue | ForEach-Object { try { if ($_.Path -and $_.Path.ToLower().StartsWith($d)) { $n++ } } catch {} }; Write-Output $n"`,
      { encoding: 'utf-8', timeout: 8000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    return Number(String(out).trim()) > 0;
  } catch {
    return false;
  }
}

/**
 * Real Process Launcher — resolves once the OS handoff/process start is confirmed.
 */
export async function launchRealProcess(
  launchUri: string,
): Promise<{ pid?: number; success: boolean; error?: string }> {
  try {
    const steamAppId = parseSteamAppId(launchUri);
    if (steamAppId) {
      launchSteamLikePlaynite(steamAppId);
      await sleep(2500);
      return { success: true };
    }

    if (
      launchUri.startsWith('com.epicgames.launcher://') ||
      launchUri.startsWith('goggalaxy://') ||
      launchUri.startsWith('shell:AppsFolder')
    ) {
      // Protocol launches from elevated AllyDeck via explorer (user integrity)
      spawn('explorer.exe', [launchUri], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
      await sleep(2200);
      return { success: true };
    }

    let cleanPath = decodeURIComponent(launchUri.replace(/^file:\/\/\/?/, '')).trim();
    let targetExe = cleanPath;
    let targetArgs: string[] = [];

    // Support paths with command-line arguments (e.g. "C:\Path\Game.exe" -arg or C:\Path\Game.exe -arg)
    if (!fs.existsSync(cleanPath)) {
      if (cleanPath.startsWith('"')) {
        const nextQuote = cleanPath.indexOf('"', 1);
        if (nextQuote > 1) {
          const candidate = cleanPath.slice(1, nextQuote);
          if (fs.existsSync(candidate)) {
            targetExe = candidate;
            targetArgs = cleanPath.slice(nextQuote + 1).trim().split(/\s+/).filter(Boolean);
          }
        }
      } else {
        const parts = cleanPath.split(/\s+/);
        for (let i = parts.length - 1; i >= 1; i--) {
          const candidate = parts.slice(0, i).join(' ');
          if (fs.existsSync(candidate)) {
            targetExe = candidate;
            targetArgs = parts.slice(i);
            break;
          }
        }
      }
    }

    targetExe = path.normalize(targetExe);
    const gameDir = path.dirname(targetExe);

    return await new Promise((resolve) => {
      let settled = false;
      const finish = (result: { pid?: number; success: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const child = spawn(targetExe, targetArgs, {
        cwd: gameDir,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });

      child.once('error', (err) => {
        finish({ success: false, error: err.message });
      });

      child.once('spawn', async () => {
        await sleep(450);
        if (isPidAlive(child.pid)) {
          child.unref();
          finish({ success: true, pid: child.pid });
        } else {
          finish({ success: false, error: 'Process exited immediately after launch' });
        }
      });

      setTimeout(() => {
        if (isPidAlive(child.pid)) {
          child.unref();
          finish({ success: true, pid: child.pid });
        } else {
          finish({ success: false, error: 'Timed out waiting for process start' });
        }
      }, 12000);
    });
  } catch (err: any) {
    console.error('Failed to launch process:', err);
    return { success: false, error: err?.message || 'Launch failed' };
  }
}

export function openFolderDialogAsync(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.ShowNewFolderButton = $true; if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }`;
      const child = spawn('powershell', ['-NoProfile', '-Command', ps], { windowsHide: false });
      let output = '';
      child.stdout.on('data', (d) => { output += d.toString(); });
      child.on('close', () => {
        const trimmed = output.trim();
        resolve(trimmed || null);
      });
      child.on('error', () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

export function openFileDialogAsync(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; $f.Filter = 'Game Executables (*.exe,*.lnk,*.bat)|*.exe;*.lnk;*.bat|All Files (*.*)|*.*'; if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.FileName }`;
      const child = spawn('powershell', ['-NoProfile', '-Command', ps], { windowsHide: false });
      let output = '';
      child.stdout.on('data', (d) => { output += d.toString(); });
      child.on('close', () => {
        const trimmed = output.trim();
        resolve(trimmed || null);
      });
      child.on('error', () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

