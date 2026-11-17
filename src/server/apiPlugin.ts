import { Plugin } from 'vite';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { hardwareDaemon } from './hardwareDaemon';
import { 
  getMountedDrives,
  scanRealSteamGames, 
  scanRealEpicGames, 
  scanRealGOGGames,
  scanRealXboxGames, 
  scanRealDirectoryGames,
  launchRealProcess,
  isPidAlive,
  isDirectoryProcessActive,
  openFolderDialogAsync,
  openFileDialogAsync,
} from './nativeScanners';
import { Game } from '../types';
import { searchStoreArtwork, fetchHltbMetadata, searchHltbCandidates } from './metadataProviders';


export function nativeScannerPlugin(): Plugin {
  const customArtworkDir = path.join(os.homedir(), '.allydeck', 'custom-artwork');
  try {
    if (!fs.existsSync(customArtworkDir)) {
      fs.mkdirSync(customArtworkDir, { recursive: true });
    }
  } catch {}

  return {
    name: 'allydeck-native-scanners',
    configureServer(server) {
      hardwareDaemon.ensureStarted();
      server.middlewares.use(async (req, res, next) => {
        // Cross-origin protection for state-changing POSTs (dev parity with electron/main.cjs).
        // The Vite page origin is the *only* client allowed to drive hardware / launch APIs.
        if (req.method === 'POST') {
          const host = req.headers.host || '';           // e.g. localhost:5173
          const origin = req.headers.origin || '';
          const originHost = origin ? origin.replace(/^https?:\/\//, '') : '';
          if (origin && originHost !== host) {
            console.warn('[AllyDeck API] Rejected cross-origin POST from Origin:', origin, req.url);
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Cross-origin request rejected' }));
            return;
          }
        }

        const url = req.url || '';

        // 0. Serve persisted custom artwork from disk: GET /custom-artwork/:filename
        if (url.startsWith('/custom-artwork/') && req.method === 'GET') {
          try {
            const cleanUrl = url.split('?')[0];
            const safeFile = path.basename(decodeURIComponent(cleanUrl));
            const artPath = path.join(customArtworkDir, safeFile);
            if (fs.existsSync(artPath) && fs.statSync(artPath).isFile()) {
              const ext = path.extname(artPath).toLowerCase();
              const mime =
                ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' :
                ext === '.webp' ? 'image/webp' :
                ext === '.gif' ? 'image/gif' :
                ext === '.svg' ? 'image/svg+xml' : 'image/png';
              res.setHeader('Content-Type', mime);
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
              res.end(fs.readFileSync(artPath));
              return;
            }
            res.statusCode = 404;
            res.end('Artwork Not Found');
          } catch (err: any) {
            res.statusCode = 500;
            res.end(err.message);
          }
          return;
        }

        // 0b. Persist uploaded custom artwork to disk: POST /api/artwork/upload
        if (url === '/api/artwork/upload' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            try {
              const { gameId, slot, dataUrl } = body ? JSON.parse(body) : {};
              if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, error: 'Invalid image dataUrl' }));
                return;
              }
              const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
              if (!match) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, error: 'Malformed base64 image' }));
                return;
              }
              const mimeSub = match[1].toLowerCase();
              const ext =
                mimeSub === 'jpeg' || mimeSub === 'jpg' ? 'jpg' :
                mimeSub === 'webp' ? 'webp' :
                mimeSub === 'gif' ? 'gif' :
                mimeSub === 'svg+xml' ? 'svg' : 'png';
              const safeId = String(gameId || 'game').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
              const safeSlot = String(slot || 'art').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
              const prefix = `${safeId}_${safeSlot}_`;

              if (!fs.existsSync(customArtworkDir)) {
                fs.mkdirSync(customArtworkDir, { recursive: true });
              }
              try {
                for (const existingFile of fs.readdirSync(customArtworkDir)) {
                  if (existingFile.startsWith(prefix)) {
                    fs.unlinkSync(path.join(customArtworkDir, existingFile));
                  }
                }
              } catch {}

              const filename = `${prefix}${Date.now()}.${ext}`;
              const fullPath = path.join(customArtworkDir, filename);
              fs.writeFileSync(fullPath, Buffer.from(match[2], 'base64'));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, url: `/custom-artwork/${filename}` }));
            } catch (err: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          });
          return;
        }

        // 1. Get Mounted Windows Drives: GET /api/drives
        if (url === '/api/drives' && req.method === 'GET') {
          try {
            const drives = getMountedDrives();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, drives }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
          return;
        }

        // 2. Directory Explorer for In-App Folder Picker: GET /api/explore
        if (url.startsWith('/api/explore') && req.method === 'GET') {
          try {
            const parsedUrl = new URL(url, 'http://localhost');
            let targetPath = parsedUrl.searchParams.get('path') || 'C:\\';
            targetPath = path.resolve(targetPath);

            let parentPath: string | null = null;
            const parsed = path.parse(targetPath);
            if (targetPath.toLowerCase() !== parsed.root.toLowerCase()) {
              parentPath = path.dirname(targetPath);
            }

            const directories: string[] = [];
            if (fs.existsSync(targetPath)) {
              try {
                const entries = fs.readdirSync(targetPath, { withFileTypes: true });
                for (const entry of entries) {
                  try {
                    if (entry.isDirectory() || entry.isSymbolicLink()) {
                      const name = entry.name;
                      if (!name.startsWith('$') && name !== 'System Volume Information' && name !== 'Recovery' && !name.startsWith('.')) {
                        directories.push(path.join(targetPath, name));
                      }
                    }
                  } catch {}
                }
              } catch (err) {
                console.warn('Readdir permission warning for', targetPath, err);
              }
            }

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              success: true,
              currentPath: targetPath,
              parentPath,
              directories: directories.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
            }));
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message, directories: [] }));
          }
          return;
        }

        // 3. Multi-Source Cover, Hero, Logo & Metadata Search
        //    POST is preferred (keys stay out of URLs); GET retained for compatibility.
        if ((url.startsWith('/api/covers/search')) && (req.method === 'GET' || req.method === 'POST')) {
          try {
            let title = '';
            let key = '';
            let rawgKey: string | undefined;
            let igdbClientId: string | undefined;
            let igdbClientSecret: string | undefined;
            let theGamesDbKey: string | undefined;
            let developer: string | undefined;
            let publisher: string | undefined;

            if (req.method === 'POST') {
              let body = '';
              req.on('data', (chunk) => { body += chunk; });
              req.on('end', async () => {
                try {
                  const b = body ? JSON.parse(body) : {};
                  title = String(b.title || '').trim();
                  key = String(b.key || '').trim();
                  rawgKey = b.rawgKey || undefined;
                  igdbClientId = b.igdbClientId || undefined;
                  igdbClientSecret = b.igdbClientSecret || undefined;
                  theGamesDbKey = b.theGamesDbKey || undefined;
                  developer = b.developer || undefined;
                  publisher = b.publisher || undefined;

                  const result = await runStoreArtworkSearch(title, {
                    steamGridDbKey: key,
                    rawgKey,
                    igdbClientId,
                    igdbClientSecret,
                    theGamesDbKey,
                    developer,
                    publisher,
                  });
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ success: true, ...result }));
                } catch (e: any) {
                  console.error('[API Cover Search Error]', e);
                  res.statusCode = 500;
                  res.end(JSON.stringify({ success: false, error: e.message, covers: [], heroes: [], logos: [] }));
                }
              });
              return;
            }

            const parsedUrl = new URL(url, 'http://localhost');
            title = parsedUrl.searchParams.get('title') || '';
            key = parsedUrl.searchParams.get('key') || '';
            rawgKey = parsedUrl.searchParams.get('rawgKey') || undefined;
            igdbClientId = parsedUrl.searchParams.get('igdbClientId') || undefined;
            igdbClientSecret = parsedUrl.searchParams.get('igdbClientSecret') || undefined;
            theGamesDbKey = parsedUrl.searchParams.get('theGamesDbKey') || undefined;
            developer = parsedUrl.searchParams.get('developer') || undefined;
            publisher = parsedUrl.searchParams.get('publisher') || undefined;

            if (!title.trim()) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, metadata: null, covers: [], heroes: [], logos: [] }));
              return;
            }

            const result = await runStoreArtworkSearch(title.trim(), {
              steamGridDbKey: key,
              rawgKey,
              igdbClientId,
              igdbClientSecret,
              theGamesDbKey,
              developer,
              publisher,
            });

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, ...result }));
          } catch (e: any) {
            console.error('[API Cover Search Error]', e);
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message, covers: [], heroes: [], logos: [] }));
          }
          return;
        }

        async function runStoreArtworkSearch(title: string, opts: {
          steamGridDbKey?: string;
          rawgKey?: string;
          igdbClientId?: string;
          igdbClientSecret?: string;
          theGamesDbKey?: string;
          developer?: string;
          publisher?: string;
        }) {
          return await searchStoreArtwork(title, {
            steamGridDbKey: opts.steamGridDbKey,
            rawgKey: opts.rawgKey,
            igdbClientId: opts.igdbClientId,
            igdbClientSecret: opts.igdbClientSecret,
            theGamesDbKey: opts.theGamesDbKey,
            developer: opts.developer ? opts.developer.trim() : undefined,
            publisher: opts.publisher ? opts.publisher.trim() : undefined,
          });
        }

        
                // 4. HowLongToBeat Search: POST & GET /api/metadata/hltb
        if (url.startsWith('/api/metadata/hltb') && (req.method === 'GET' || req.method === 'POST')) {
          try {
            let title = '';
            let wantsCandidates = false;
            let query = '';

            if (req.method === 'POST') {
              let body = '';
              req.on('data', (chunk) => { body += chunk; });
              req.on('end', async () => {
                try {
                  const b = body ? JSON.parse(body) : {};
                  title = String(b.title || '').trim();
                  query = String(b.query || title).trim();
                  wantsCandidates = Boolean(b.candidates || b.query);

                  if (wantsCandidates) {
                    const candidates = await searchHltbCandidates(query);
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ success: true, candidates }));
                    return;
                  }

                  if (!title) {
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ success: true, hltb: null }));
                    return;
                  }
                  const hltb = await fetchHltbMetadata(title);
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ success: true, hltb }));
                } catch (err: any) {
                  res.statusCode = 500;
                  res.end(JSON.stringify({ success: false, error: err.message, hltb: null, candidates: [] }));
                }
              });
              return;
            } else {
              const parsedUrl = new URL(url, 'http://localhost');
              title = String(parsedUrl.searchParams.get('title') || '').trim();
              query = String(parsedUrl.searchParams.get('query') || title).trim();
              wantsCandidates = parsedUrl.searchParams.get('candidates') === 'true' || Boolean(parsedUrl.searchParams.get('query'));

              if (wantsCandidates) {
                const candidates = await searchHltbCandidates(query);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, candidates }));
                return;
              }

              if (!title) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, hltb: null }));
                return;
              }
              const hltb = await fetchHltbMetadata(title);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, hltb }));
              return;
            }
          } catch (e: any) {
            console.error('[API HLTB Search Error]', e);
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message, hltb: null, candidates: [] }));
          }
          return;
        }

        // 5. Open Native Folder Browser Dialog: POST /api/browse-folder
        if (url === '/api/browse-folder' && req.method === 'POST') {
          try {
            const selectedPath = await openFolderDialogAsync();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, path: selectedPath }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
          return;
        }

        // 5b. Open Native File Picker Dialog: POST /api/browse-file
        if (url === '/api/browse-file' && req.method === 'POST') {
          try {
            const selectedPath = await openFileDialogAsync();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, path: selectedPath }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
          return;
        }

        // 3. Hardware Real Telemetry: GET /api/hardware/telemetry (Zero Latency In-Memory)
        if (url === '/api/hardware/telemetry' && req.method === 'GET') {
          try {
            const data = hardwareDaemon.getTelemetry();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, telemetry: data }));
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
          return;
        }

        // 4. Hardware Master Volume: POST /api/hardware/volume (Zero Latency IPC)
        if (url === '/api/hardware/volume' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const { volume } = JSON.parse(body);
              hardwareDaemon.setVolume(Number(volume));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        // 5. Hardware Brightness: POST /api/hardware/brightness (Zero Latency IPC)
        if (url === '/api/hardware/brightness' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const { brightness } = JSON.parse(body);
              hardwareDaemon.setBrightness(Number(brightness));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        // 6. Hardware TDP Profile: POST /api/hardware/tdp (Zero Latency IPC)
        if (url === '/api/hardware/tdp' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const { profile, watts } = JSON.parse(body);
              hardwareDaemon.setTdp(String(profile || ''), Number(watts || 15));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        // 7. Switch to Windows Desktop: POST /api/hardware/desktop
        if (url === '/api/hardware/desktop' && req.method === 'POST') {
          try {
            spawn('explorer.exe', [], { detached: true, stdio: 'ignore' }).unref();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true }));
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
          return;
        }

        // 8. Real Scan Endpoint: POST /api/scan
        if (url === '/api/scan' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const settings = body ? JSON.parse(body) : {};
              const foundGames: Game[] = [];

              // Scan Steam (across all drives and configured folders)
              if (settings.steamEnabled !== false) {
                const steamCustom = [
                  ...(settings.steamCustomPaths || []),
                  ...(settings.customFoldersToScan || []),
                  ...(settings.drivesToScan || []),
                ];
                const steam = scanRealSteamGames(steamCustom);
                if (Array.isArray(steam)) foundGames.push(...steam);
              }

              // Scan Epic Games (Async with live art resolver)
              if (settings.epicEnabled !== false) {
                const epicCustom = [
                  ...(settings.customFoldersToScan || []),
                  ...(settings.drivesToScan || []),
                ];
                const epic = await scanRealEpicGames(epicCustom);
                if (Array.isArray(epic)) foundGames.push(...epic);
              }

              // Scan GOG Galaxy & GOG Games (Async with live art resolver)
              if (settings.gogEnabled !== false) {
                const gogCustom = [
                  ...(settings.customFoldersToScan || []),
                  ...(settings.drivesToScan || []),
                ];
                const gog = await scanRealGOGGames(gogCustom);
                if (Array.isArray(gog)) foundGames.push(...gog);
              }

              // Scan Xbox & Windows Verified Games
              if (settings.xboxEnabled !== false) {
                const xbox = await scanRealXboxGames();
                if (Array.isArray(xbox)) foundGames.push(...xbox);
              }

              // Scan User Selected Drives and Custom Folders (Async with live art resolver)
              const customTargets: string[] = [
                ...(settings.drivesToScan || []),
                ...(settings.customFoldersToScan || []),
              ];

              if (customTargets.length > 0) {
                const extList = settings.customExtensions || ['.exe', '.iso', '.chd', '.nsp', '.xci', '.bin', '.zip', '.rvz'];
                const depth = settings.scanDepth || 3;
                const dirGames = await scanRealDirectoryGames(customTargets, extList, depth);
                if (Array.isArray(dirGames)) foundGames.push(...dirGames);
              }

              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, games: foundGames }));
            } catch (err: any) {
              console.error('Scan error:', err);
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          });
          return;
        }

        // 8b. Ubisoft Connect Encrypted Vault: POST /api/hardware/ubisoft-vault
        if (url === '/api/hardware/ubisoft-vault' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            try {
              const { password } = body ? JSON.parse(body) : {};
              hardwareDaemon.setUbisoftPassword(String(password || ''));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true }));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          });
          return;
        }

        // 9. Real Launch Endpoint: POST /api/launch
        if (url === '/api/launch' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const { launchUri } = JSON.parse(body);
              hardwareDaemon.armUbisoftAutoLogin();
              const result = await launchRealProcess(launchUri);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(result));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          });
          return;
        }

        // 9b. Process alive check: GET /api/process/alive?pid=
        if (url.startsWith('/api/process/alive') && req.method === 'GET') {
          try {
            const u = new URL(req.url || '', 'http://127.0.0.1');
            const pid = Number(u.searchParams.get('pid'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, alive: isPidAlive(pid), pid }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
          return;
        }

        // 9c. Playnite-style folder process watch
        if (url.startsWith('/api/process/dir-active') && req.method === 'GET') {
          try {
            const u = new URL(req.url || '', 'http://127.0.0.1');
            const dir = u.searchParams.get('path') || '';
            let active = await hardwareDaemon.isDirectoryActive(dir);
            if (!active) active = isDirectoryProcessActive(dir);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, active, path: dir }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
          return;
        }

        // 9d. Focus or kill game process
        if (url === '/api/process/focus' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', async () => {
            try {
              const { pid, installDir } = body ? JSON.parse(body) : {};
              const focused = await hardwareDaemon.focusGame(Number(pid || 0), String(installDir || ''));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, focused }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        if (url === '/api/process/kill' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', async () => {
            try {
              const { pid, installDir } = body ? JSON.parse(body) : {};
              const killed = await hardwareDaemon.killGame(Number(pid || 0), String(installDir || ''));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, killed }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        if (url === '/api/system/fse-mode' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const { enable } = body ? JSON.parse(body) : {};
              hardwareDaemon.setFse(Boolean(enable));
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, fseActive: Boolean(enable) }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        if (url === '/api/system/fse-register' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', async () => {
            try {
              const { action } = body ? JSON.parse(body) : {};
              const act = action === 'unregister' ? 'unregister' : 'register';
              const result = await hardwareDaemon.manageFseHome(act);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(result));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        if (url === '/api/system/power' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const { action } = body ? JSON.parse(body) : {};
              if (action === 'sleep' || action === 'restart' || action === 'shutdown') {
                hardwareDaemon.systemPower(action);
              }
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true }));
            } catch (e: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: e.message }));
            }
          });
          return;
        }

        if (url.startsWith('/api/hardware/ally-button') && req.method === 'GET') {
          const u = new URL(req.url || '', 'http://127.0.0.1');
          const since = Number(u.searchParams.get('since') || 0);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, event: hardwareDaemon.consumeAllyButtonEvent(since) }));
          return;
        }

        next();
      });
    },
  };
}
