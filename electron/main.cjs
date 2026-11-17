const { app, BrowserWindow, globalShortcut, ipcMain, dialog, powerMonitor } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');

// Match Windows 11 FSE Sparse Identity AUMID so Windows treats AllyDeck as the native FSE Home Shell
try {
  app.setAppUserModelId('Antigravity.AllyDeck_by4wjhxmygwn4!App');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
} catch {}

const logPath = path.join(os.homedir(), 'allydeck-launch.log');
function log(msg) {
  try {
    // Automatically truncate if log exceeds 50KB so it never grows large
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > 50 * 1024) {
      fs.writeFileSync(logPath, `[${new Date().toISOString()}] (Log rotated)\n`);
    }
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

log(`=== AllyDeck Process Launched pid=${process.pid} ===`);

process.on('uncaughtException', (err) => {
  log(`UNCAUGHT EXCEPTION: ${err && err.stack ? err.stack : err}`);
});
process.on('unhandledRejection', (err) => {
  log(`UNHANDLED REJECTION: ${err && err.stack ? err.stack : err}`);
});

// Enforce single instance lock so multiple AllyDeck processes never collide
const gotTheLock = app.requestSingleInstanceLock();
log(`requestSingleInstanceLock result: ${gotTheLock}`);
if (!gotTheLock) {
  log('Another instance is already running! Terminating this duplicate process.');
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let serverInstance = null;

// Embedded Express / Connect Static & API server for production distribution
function startEmbeddedBackend(port = 3456) {
  return new Promise((resolve) => {
    const express = require('express');
    const serverApp = express();
    serverApp.use(express.json({ limit: '25mb' }));

    const customArtworkDir = path.join(os.homedir(), '.allydeck', 'custom-artwork');
    try {
      if (!fs.existsSync(customArtworkDir)) {
        fs.mkdirSync(customArtworkDir, { recursive: true });
      }
    } catch {}

    // ── Cross-origin guard ─────────────────────────────────────────────────
    // The API can execute arbitrary launch URIs and write power limits, so all
    // state-changing POSTs must originate from the launcher's own page. GETs
    // are additionally protected by Same-Origin Policy (no ACAO header sent).
    const allowedOrigins = new Set();
    serverApp.use((req, res, next) => {
      if (req.method !== 'POST') return next();
      const origin = req.headers.origin;
      const referer = req.headers.referer;
      const host = req.headers.host;
      const isAllowedOrigin = origin && allowedOrigins.has(origin);
      const isAllowedReferer = referer && (referer.startsWith('http://127.0.0.1') || referer.startsWith('http://localhost'));
      const isLocalhostHost = host && (host.startsWith('127.0.0.1') || host.startsWith('localhost'));

      if (!isAllowedOrigin && !isAllowedReferer && (!isLocalhostHost || origin)) {
        console.warn('[AllyDeck Backend] Rejected cross-origin POST', origin || '(no Origin)', req.url);
        res.status(403).json({ success: false, error: 'Cross-origin request rejected' });
        return;
      }
      next();
    });

    // Persist uploaded custom artwork to disk so localStorage never overflows 5MB
    serverApp.post('/api/artwork/upload', (req, res) => {
      try {
        const { gameId, slot, dataUrl } = req.body || {};
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
          return res.status(400).json({ success: false, error: 'Invalid image dataUrl' });
        }
        const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!match) {
          return res.status(400).json({ success: false, error: 'Malformed base64 image' });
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
        // Remove previous custom art for this exact game + slot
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
        res.json({ success: true, url: `/custom-artwork/${filename}` });
      } catch (err) {
        console.error('[Artwork Upload Error]', err);
        res.status(500).json({ success: false, error: err.message });
      }
    });

    // Import and register server API routes
    try {
      const { hardwareDaemon } = require('../dist-server/hardwareDaemon.cjs');
      // Defer PowerShell daemon spawn slightly so the HTTP server binds and paints the UI immediately
      setImmediate(() => {
        hardwareDaemon.ensureStarted();
      });

      // Summon AllyDeck immediately when ROG Ally hardware Home/QAM button is pressed mid-game
      hardwareDaemon.onAllyButton((btn) => {
        log(`ROG Ally hardware button pressed: ${btn}`);
        if (mainWindow) {
          try {
            mainWindow.webContents.setFrameRate(60);
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.setFullScreen(true);
            mainWindow.setKiosk(true);
            mainWindow.focus();
            hardwareDaemon.focusGame(process.pid, '');
          } catch {}
        }
      });
      const { getMountedDrives, scanRealSteamGames, scanRealEpicGames, scanRealGOGGames, scanRealXboxGames, scanRealDirectoryGames, launchRealProcess, isPidAlive, isDirectoryProcessActive } = require('../dist-server/nativeScanners.cjs');
      const { listSubdirectories } = require('../dist-server/directoryExplorer.cjs');
      const { pickBestTitleMatch, isCloseTitleMatch, scoreTitleMatch, searchQueryVariants } = require('../dist-server/titleMatch.cjs');
      const { resolveMultiSourceMetadata, searchStoreArtwork, fetchHltbMetadata, searchHltbCandidates } = require('../dist-server/metadataProviders.cjs');

      serverApp.get('/api/drives', (req, res) => {
        res.json({ success: true, drives: getMountedDrives() });
      });

      serverApp.get('/api/explore', (req, res) => {
        const targetPath = req.query.path || undefined;
        res.json({ success: true, ...listSubdirectories(targetPath) });
      });

      // In-memory LRU cache for cover and metadata search results
      const coverSearchCache = new Map();

      async function runCoverSearch(title, opts) {
        const cacheKey = `${title.toLowerCase()}_${(opts.developer || '').toLowerCase()}_${(opts.publisher || '').toLowerCase()}_${opts.steamGridDbKey || ''}_${opts.rawgKey || ''}`;
        if (coverSearchCache.has(cacheKey)) {
          return { ...coverSearchCache.get(cacheKey), fromCache: true };
        }
        const result = await searchStoreArtwork(title, opts);
        if (coverSearchCache.size > 150) {
          const firstKey = coverSearchCache.keys().next().value;
          coverSearchCache.delete(firstKey);
        }
        coverSearchCache.set(cacheKey, result);
        return result;
      }

      // POST preferred: API keys stay out of URLs (referrers/proxies/logs)
      serverApp.post('/api/covers/search', async (req, res) => {
        try {
          const b = req.body || {};
          const title = String(b.title || '').trim();
          if (!title) {
            return res.json({ success: true, metadata: null, covers: [], heroes: [], logos: [] });
          }
          const result = await runCoverSearch(title, {
            steamGridDbKey: b.key || '',
            rawgKey: b.rawgKey,
            igdbClientId: b.igdbClientId,
            igdbClientSecret: b.igdbClientSecret,
            theGamesDbKey: b.theGamesDbKey,
            developer: b.developer ? String(b.developer).trim() : undefined,
            publisher: b.publisher ? String(b.publisher).trim() : undefined,
          });
          res.json({ success: true, ...result });
        } catch (e) {
          console.error('[API Cover Search Error]', e);
          res.status(500).json({ success: false, error: e.message, covers: [], heroes: [], logos: [] });
        }
      });

      serverApp.get('/api/covers/search', async (req, res) => {
        try {
          const title = String(req.query.title || '').trim();
          const key = String(req.query.key || '');
          const rawgKey = req.query.rawgKey ? String(req.query.rawgKey) : undefined;
          const igdbClientId = req.query.igdbClientId ? String(req.query.igdbClientId) : undefined;
          const igdbClientSecret = req.query.igdbClientSecret ? String(req.query.igdbClientSecret) : undefined;
          const theGamesDbKey = req.query.theGamesDbKey ? String(req.query.theGamesDbKey) : undefined;
          const developer = req.query.developer ? String(req.query.developer).trim() : undefined;
          const publisher = req.query.publisher ? String(req.query.publisher).trim() : undefined;

          if (!title) {
            return res.json({ success: true, metadata: null, covers: [], heroes: [], logos: [] });
          }

          const result = await runCoverSearch(title, {
            steamGridDbKey: key,
            rawgKey,
            igdbClientId,
            igdbClientSecret,
            theGamesDbKey,
            developer,
            publisher,
          });

          res.json({ success: true, ...result });
        } catch (e) {
          console.error('[API Cover Search Error]', e);
          res.status(500).json({ success: false, error: e.message, covers: [], heroes: [], logos: [] });
        }
      });

      
      // Open Native Folder Dialog: POST /api/browse-folder
      serverApp.post('/api/browse-folder', async (req, res) => {
        try {
          const preferred = ['D:\\', 'E:\\', 'F:\\', 'C:\\'].find((root) => fs.existsSync(root)) || undefined;
          const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Select Game or ROM Folder',
            defaultPath: preferred,
            properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
          });
          if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
            res.json({ success: true, path: result.filePaths[0] });
          } else {
            res.json({ success: true, path: null });
          }
        } catch (err) {
          res.status(500).json({ success: false, error: err.message });
        }
      });

      // Open Native File Dialog: POST /api/browse-file
      serverApp.post('/api/browse-file', async (req, res) => {
        try {
          const preferred = ['D:\\', 'E:\\', 'F:\\', 'C:\\'].find((root) => fs.existsSync(root)) || undefined;
          const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Select Game Executable',
            defaultPath: preferred,
            filters: [
              { name: 'Game Executables', extensions: ['exe', 'lnk', 'bat', 'cmd', 'iso'] },
              { name: 'All Files', extensions: ['*'] }
            ],
            properties: ['openFile', 'dontAddToRecent'],
          });
          if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
            res.json({ success: true, path: result.filePaths[0] });
          } else {
            res.json({ success: true, path: null });
          }
        } catch (err) {
          res.status(500).json({ success: false, error: err.message });
        }
      });

      serverApp.get('/api/hardware/telemetry', (req, res) => {
        res.json({ success: true, telemetry: hardwareDaemon.getTelemetry() });
      });

      // HowLongToBeat Search: POST & GET /api/metadata/hltb
      serverApp.post('/api/metadata/hltb', async (req, res) => {
        try {
          const b = req.body || {};
          const title = String(b.title || '').trim();
          const query = String(b.query || title).trim();
          const wantsCandidates = Boolean(b.candidates || b.query);

          if (wantsCandidates) {
            const candidates = await searchHltbCandidates(query);
            return res.json({ success: true, candidates });
          }

          if (!title) {
            return res.json({ success: true, hltb: null });
          }
          const hltb = await fetchHltbMetadata(title);
          res.json({ success: true, hltb });
        } catch (e) {
          console.error('[API HLTB Search Error]', e);
          res.status(500).json({ success: false, error: e.message, hltb: null, candidates: [] });
        }
      });

      serverApp.get('/api/metadata/hltb', async (req, res) => {
        try {
          const title = String(req.query.title || '').trim();
          const query = String(req.query.query || title).trim();
          const wantsCandidates = req.query.candidates === 'true' || Boolean(req.query.query);

          if (wantsCandidates) {
            const candidates = await searchHltbCandidates(query);
            return res.json({ success: true, candidates });
          }

          if (!title) {
            return res.json({ success: true, hltb: null });
          }
          const hltb = await fetchHltbMetadata(title);
          res.json({ success: true, hltb });
        } catch (e) {
          console.error('[API HLTB Search Error]', e);
          res.status(500).json({ success: false, error: e.message, hltb: null, candidates: [] });
        }
      });

      serverApp.post('/api/hardware/volume', (req, res) => {
        const { volume } = req.body;
        hardwareDaemon.setVolume(Number(volume));
        res.json({ success: true });
      });

      serverApp.post('/api/hardware/brightness', (req, res) => {
        const { brightness } = req.body;
        hardwareDaemon.setBrightness(Number(brightness));
        res.json({ success: true });
      });

      serverApp.post('/api/hardware/tdp', (req, res) => {
        const { profile, watts } = req.body;
        hardwareDaemon.setTdp(String(profile || ''), Number(watts || 15));
        res.json({ success: true });
      });

      serverApp.post('/api/hardware/refresh-rate', (req, res) => {
        const { refreshRate } = req.body || {};
        hardwareDaemon.setRefreshRate(Number(refreshRate || 120));
        res.json({ success: true });
      });

      serverApp.get('/api/hardware/ally-button', (req, res) => {
        const since = Number(req.query.since || 0);
        res.json({ success: true, event: hardwareDaemon.consumeAllyButtonEvent(since) });
      });

      serverApp.post('/api/hardware/desktop', (req, res) => {
        hardwareDaemon.setFse(false);
        if (mainWindow) {
          mainWindow.setKiosk(false);
          mainWindow.setFullScreen(false);
          mainWindow.minimize();
        }
        res.json({ success: true });
      });

      serverApp.post('/api/scan', async (req, res) => {
        try {
          const settings = req.body || {};
          const games = [];
          
          if (settings.steamEnabled !== false) {
            try {
              const steamCustom = [
                ...(settings.steamCustomPaths || []),
                ...(settings.customFoldersToScan || []),
                ...(settings.drivesToScan || []),
              ];
              games.push(...scanRealSteamGames(steamCustom));
            } catch (steamErr) {
              console.error('Steam scanner error:', steamErr);
            }
          }

          if (settings.epicEnabled !== false) {
            try {
              const epicCustom = [
                ...(settings.customFoldersToScan || []),
                ...(settings.drivesToScan || []),
              ];
              games.push(...await scanRealEpicGames(epicCustom));
            } catch (epicErr) {
              console.error('Epic scanner error:', epicErr);
            }
          }

          if (settings.gogEnabled !== false) {
            try {
              const gogCustom = [
                ...(settings.customFoldersToScan || []),
                ...(settings.drivesToScan || []),
              ];
              games.push(...await scanRealGOGGames(gogCustom));
            } catch (gogErr) {
              console.error('GOG scanner error:', gogErr);
            }
          }

          if (settings.xboxEnabled !== false) {
            try {
              games.push(...await scanRealXboxGames());
            } catch (xboxErr) {
              console.error('Xbox scanner error:', xboxErr);
            }
          }

          const customTargets = [...(settings.drivesToScan || []), ...(settings.customFoldersToScan || [])];
          if (customTargets.length > 0) {
            try {
              games.push(...await scanRealDirectoryGames(customTargets, settings.customExtensions, settings.scanDepth));
            } catch (dirErr) {
              console.error('Directory scanner error:', dirErr);
            }
          }

          res.json({ success: true, games });
        } catch (e) {
          console.error('API /api/scan critical error:', e);
          res.json({ success: true, games: [] });
        }
      });

      serverApp.post('/api/hardware/ubisoft-vault', (req, res) => {
        const { password } = req.body || {};
        hardwareDaemon.setUbisoftPassword(String(password || ''));
        res.json({ success: true });
      });

      serverApp.post('/api/launch', async (req, res) => {
        try {
          const { launchUri } = req.body;
          hardwareDaemon.armUbisoftAutoLogin();
          const result = await launchRealProcess(String(launchUri || ''));
          res.json(result);
        } catch (e) {
          res.status(500).json({ success: false, error: e.message });
        }
      });

      serverApp.get('/api/process/alive', (req, res) => {
        const pid = Number(req.query.pid);
        res.json({ success: true, alive: isPidAlive(pid), pid });
      });

      serverApp.get('/api/process/dir-active', async (req, res) => {
        const dir = String(req.query.path || '');
        let active = false;
        try {
          // Zero-overhead in-memory daemon check
          active = await hardwareDaemon.isDirectoryActive(dir);
        } catch {}
        if (!active) {
          try {
            active = isDirectoryProcessActive(dir);
          } catch {}
        }
        res.json({ success: true, active, path: dir });
      });

      serverApp.post('/api/process/focus', async (req, res) => {
        try {
          const { pid, installDir } = req.body || {};
          const focused = await hardwareDaemon.focusGame(Number(pid || 0), String(installDir || ''));
          res.json({ success: true, focused });
        } catch (e) {
          res.status(500).json({ success: false, error: e.message });
        }
      });

      serverApp.post('/api/process/kill', async (req, res) => {
        try {
          const { pid, installDir } = req.body || {};
          const killed = await hardwareDaemon.killGame(Number(pid || 0), String(installDir || ''));
          res.json({ success: true, killed });
        } catch (e) {
          res.status(500).json({ success: false, error: e.message });
        }
      });

      serverApp.post('/api/system/fse-mode', (req, res) => {
        const { enable } = req.body || {};
        const wantFse = Boolean(enable);
        hardwareDaemon.setFse(wantFse);
        if (!wantFse && mainWindow) {
          mainWindow.setKiosk(false);
          mainWindow.setFullScreen(false);
          mainWindow.minimize();
        } else if (wantFse && mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.setFullScreen(true);
          mainWindow.setKiosk(true);
          mainWindow.focus();
        }
        res.json({ success: true, fseActive: wantFse });
      });

      serverApp.post('/api/system/fse-register', async (req, res) => {
        try {
          const { action } = req.body || {};
          const act = action === 'unregister' ? 'unregister' : 'register';
          const installDir = path.dirname(process.execPath);
          const wasFull = mainWindow ? mainWindow.isFullScreen() : false;
          if (mainWindow && wasFull) {
            try { mainWindow.setKiosk(false); } catch {}
          }
          const result = await hardwareDaemon.manageFseHome(act, installDir);
          if (mainWindow && wasFull) {
            try {
              mainWindow.setKiosk(true);
              mainWindow.focus();
            } catch {}
          }
          res.json(result);
        } catch (e) {
          res.status(500).json({ success: false, error: e.message });
        }
      });

      serverApp.post('/api/system/power', (req, res) => {
        const { action } = req.body || {};
        if (action === 'sleep' || action === 'restart' || action === 'shutdown') {
          hardwareDaemon.systemPower(action);
        }
        res.json({ success: true });
      });

      serverApp.get('/api/system/fullscreen', (req, res) => {
        if (mainWindow) {
          const isFull = mainWindow.isFullScreen();
          res.json({ success: true, isFullscreen: isFull });
        } else {
          res.json({ success: false, isFullscreen: false });
        }
      });

      serverApp.post('/api/system/fullscreen', (req, res) => {
        if (mainWindow) {
          const isFull = mainWindow.isFullScreen();
          if (isFull) {
            mainWindow.setKiosk(false);
            mainWindow.setFullScreen(false);
            mainWindow.maximize();
            res.json({ success: true, isFullscreen: false });
          } else {
            mainWindow.unmaximize();
            mainWindow.setFullScreen(true);
            mainWindow.setKiosk(true);
            res.json({ success: true, isFullscreen: true });
          }
        } else {
          res.json({ success: false });
        }
      });

      serverApp.post('/api/system/minimize', (req, res) => {
        if (mainWindow) mainWindow.minimize();
        res.json({ success: true });
      });

      // Leave kiosk and enter EcoQoS (1fps) so the game takes 100% foreground resources
      serverApp.post('/api/system/suspend', (req, res) => {
        const { pid, installDir } = req.body || {};
        if (mainWindow) {
          try { mainWindow.webContents.setFrameRate(1); } catch {}
          mainWindow.setKiosk(false);
          mainWindow.setFullScreen(false);
          mainWindow.minimize();
        }
        if (pid || installDir) {
          hardwareDaemon.focusGame(Number(pid || 0), String(installDir || '')).catch(() => {});
        }
        res.json({ success: true });
      });

      serverApp.post('/api/system/resume', (req, res) => {
        hardwareDaemon.sweepPopups();
        if (mainWindow) {
          try { mainWindow.webContents.setFrameRate(60); } catch {}
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.setFullScreen(true);
          mainWindow.setKiosk(true);
          mainWindow.focus();
        }
        hardwareDaemon.focusGame(process.pid, '').catch(() => {});
        res.json({ success: true });
      });

      serverApp.post('/api/system/quit', (req, res) => {
        app.quit();
        res.json({ success: true });
      });

    } catch (err) {
      console.error('API registration error:', err);
    }

    // Serve static client bundle (Asar-compatible reading)
    const distPath = path.join(__dirname, '..', 'dist');
    const MIME_TYPES = {
      '.html': 'text/html; charset=UTF-8',
      '.js': 'application/javascript; charset=UTF-8',
      '.css': 'text/css; charset=UTF-8',
      '.json': 'application/json; charset=UTF-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.ttf': 'font/ttf',
    };

    serverApp.use((req, res) => {
      try {
        let reqPath = req.path;
        if (reqPath && reqPath.startsWith('/custom-artwork/')) {
          const safeFile = path.basename(decodeURIComponent(reqPath));
          const artPath = path.join(customArtworkDir, safeFile);
          if (fs.existsSync(artPath) && fs.statSync(artPath).isFile()) {
            const ext = path.extname(artPath).toLowerCase();
            res.setHeader('Content-Type', MIME_TYPES[ext] || 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.end(fs.readFileSync(artPath));
          }
          return res.status(404).send('Artwork Not Found');
        }
        if (reqPath === '/' || !reqPath) reqPath = '/index.html';
        let filePath = path.join(distPath, reqPath);

        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          const ext = path.extname(filePath).toLowerCase();
          res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
          const content = fs.readFileSync(filePath);
          return res.end(content);
        }

        // SPA Fallback: index.html
        const indexPath = path.join(distPath, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.setHeader('Content-Type', 'text/html; charset=UTF-8');
          const indexHtml = fs.readFileSync(indexPath);
          return res.end(indexHtml);
        }

        res.status(404).send('Not Found');
      } catch (e) {
        res.status(500).send(e.message);
      }
    });

    const tryListen = (listenPort) => {
      try {
        const server = http.createServer(serverApp);
        server.listen(listenPort, '127.0.0.1', () => {
          const addr = server.address();
          const actualPort = (addr && typeof addr === 'object' && addr.port) ? addr.port : (listenPort || 3456);
          // Whitelist the launcher's own serving origin (both loopback spellings)
          allowedOrigins.add(`http://127.0.0.1:${actualPort}`);
          allowedOrigins.add(`http://localhost:${actualPort}`);
          serverInstance = server;
          log(`Embedded backend server bound to port ${actualPort}`);
          resolve(`http://127.0.0.1:${actualPort}`);
        });

        server.on('error', (err) => {
          log(`[AllyDeck Backend server error] ${err.message}`);
          console.warn('[AllyDeck Backend]', err.message);
          if (listenPort !== 0) {
            tryListen(0); // Fallback to dynamic port
          } else {
            resolve('http://127.0.0.1:3456');
          }
        });
      } catch (e) {
        log(`[AllyDeck Backend Catch] ${e.message}`);
        console.error('[AllyDeck Backend Catch]', e);
        resolve('http://127.0.0.1:3456');
      }
    };

    tryListen(port);
  });
}

async function createWindow() {
  log('createWindow: start');
  const distHtmlPath = path.join(__dirname, '..', 'dist', 'index.html');
  const hasBuiltDist = fs.existsSync(distHtmlPath);
  const isDev = process.env.VITE_DEV === 'true' || (!hasBuiltDist && !app.isPackaged);
  log(`createWindow: isDev=${isDev}, hasBuiltDist=${hasBuiltDist}, isPackaged=${app.isPackaged}`);

  // 1. Create and display window IMMEDIATELY so the process never appears hung
  mainWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    fullscreen: true,
    kiosk: true,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#07080a',
    show: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false, // Allows local file covers and direct launcher URIs
    },
  });

  mainWindow.show();
  mainWindow.focus();
  log('createWindow: BrowserWindow created and shown');

  // 2. Start embedded backend server
  let targetUrl = 'http://localhost:5173';
  if (!isDev || hasBuiltDist) {
    try {
      log('Starting embedded backend server...');
      targetUrl = await Promise.race([
        startEmbeddedBackend(3456),
        new Promise((resolve) => setTimeout(() => resolve('http://127.0.0.1:3456'), 3000))
      ]);
      log(`Embedded backend resolved to: ${targetUrl}`);
    } catch (e) {
      log(`Embedded backend error: ${e && e.message ? e.message : e}`);
      targetUrl = 'http://127.0.0.1:3456';
    }
  }

  // 3. Navigation guards
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      if (!isLoopback && parsed.protocol !== 'file:') {
        log(`Blocked external navigation to: ${url}`);
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    log('mainWindow: did-finish-load successful');
  });

  // 4. Retry loop with direct file fallback
  let failedLoadAttempts = 0;
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    log(`mainWindow: did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
    if (errorCode === -3) return; // ERR_ABORTED is benign (navigation superseded)
    failedLoadAttempts += 1;
    if (failedLoadAttempts === 2 && hasBuiltDist) {
      log(`Falling back to direct file load: ${distHtmlPath}`);
      mainWindow.loadFile(distHtmlPath).catch((err) => log(`loadFile error: ${err}`));
      return;
    }
    if (failedLoadAttempts >= 5) return;
    setTimeout(() => {
      if (mainWindow) {
        log(`Retrying loadURL(${targetUrl})...`);
        mainWindow.loadURL(targetUrl);
      }
    }, 1000);
  });

  log(`Loading targetUrl: ${targetUrl}`);
  mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    log('mainWindow: closed');
    mainWindow = null;
  });

  // Global F11 to toggle Fullscreen / Windowed
  globalShortcut.register('F11', () => {
    if (mainWindow) {
      const isFull = mainWindow.isFullScreen();
      if (isFull) {
        mainWindow.setKiosk(false);
        mainWindow.setFullScreen(false);
        mainWindow.maximize();
      } else {
        mainWindow.unmaximize();
        mainWindow.setFullScreen(true);
        mainWindow.setKiosk(true);
      }
    }
  });
}

app.whenReady().then(() => {
  createWindow();

  // Modern Standby Wake Hook: re-apply active TDP 2s after wake when the ASUS EC resets
  try {
    powerMonitor.on('resume', () => {
      log('powerMonitor: system resumed from sleep');
      setTimeout(() => {
        try {
          const { hardwareDaemon } = require('../dist-server/hardwareDaemon.cjs');
          hardwareDaemon.reapplyTdp();
        } catch {}
      }, 2000);
    });
  } catch {}

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.setFullScreen(true);
      mainWindow.setKiosk(true);
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (serverInstance) {
      try {
        serverInstance.close();
      } catch {}
    }
    app.quit();
  }
});
