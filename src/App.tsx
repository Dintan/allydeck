import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Game, GameSource, HardwareState, AppSettings, SortOrder } from './types';
import { LibraryManager } from './services/scanners/libraryManager';
import { HardwareService } from './services/hardware/hardwareService';
import { FseService } from './services/hardware/fseService';
import { ProcessWatchdog } from './services/processWatchdog';
import { resumeLauncher, sleep, suspendLauncher } from './services/hardware/launcherShell';
import { soundEngine } from './services/sound/soundEngine';
import { useGamepadNav } from './hooks/useGamepadNav';
import { isAppInputActive } from './hooks/inputGate';

import { HeroBanner } from './components/HeroBanner';
import { GameGrid } from './components/GameGrid';
import { QuickAccessMenu } from './components/QuickAccessMenu';
import { GameDetailModal } from './components/GameDetailModal';
import { SettingsModal } from './components/SettingsModal';
import { VirtualKeyboard } from './components/VirtualKeyboard';
import { LaunchOverlay } from './components/LaunchOverlay';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { NowPlayingBar } from './components/NowPlayingBar';
import { ControllerBadge } from './components/ControllerBadge';
import {
  Battery, BatteryCharging, BatteryWarning, Flame,
  Heart, Search, Settings, X, Plus, SlidersHorizontal
} from 'lucide-react';
import { SteamGridDbService } from './services/metadata/steamGridDb';
import { fetchGameHltb } from './services/metadata/howLongToBeat';

const SORT_LABELS: Record<SortOrder, string> = {
  recent: 'Recent',
  playtime: 'Playtime',
  alphabetical: 'A–Z',
  added: 'Added',
};

const libraryManager = new LibraryManager();
const hardwareService = new HardwareService();
const fseService = new FseService();
const processWatchdog = new ProcessWatchdog();

const DEFAULT_SETTINGS: AppSettings = {
  fse: {
    isFseEnabled: true,
    isShellModeEnabled: false,
    suspendLauncherOnGame: true,
    restoreOnExit: true,
    autoStartOnBoot: true,
    targetDisplayHz: 120,
  },
  scanner: {
    steamEnabled: true,
    steamCustomPaths: [],
    epicEnabled: true,
    xboxEnabled: true,
    gogEnabled: true,
    drivesToScan: ['C:\\', 'D:\\', 'F:\\'],
    customFoldersToScan: [],
    customExtensions: ['.exe', '.iso', '.chd', '.nsp', '.xci', '.bin', '.zip', '.rvz'],
    scanDepth: 3,
  },
  metadata: {
    steamGridDbApiKey: '',
    rawgApiKey: '',
    igdbClientId: '',
    igdbClientSecret: '',
    theGamesDbApiKey: '',
    preferredMetadataSource: 'auto',
    autoFetchCovers: true,
    preferredCoverStyle: 'alternate',
  },
  layout: {
    mode: 'carousel',
    cardSize: 'M',
    columnsAuto: true,
    manualColumns: 5,
    heroMode: 'on',
  },
  soundEnabled: true,
};


/**
 * Fullscreen "Ambient Key Art Bloom" for the focused game.
 * Uses two stacked image layers with an opacity crossfade instead of remounting
 * a fullscreen blur-3xl layer on every focus change (remount = hard cut + full re-raster).
 */
const AmbientBackdrop: React.FC<{ gameId: string | undefined; imageUrl: string | undefined }> = ({
  gameId,
  imageUrl,
}) => {
  const [layers, setLayers] = useState<[
    { url: string | null; opacity: number },
    { url: string | null; opacity: number }
  ]>(() => [
    { url: imageUrl || null, opacity: imageUrl ? 0.35 : 0 },
    { url: null, opacity: 0 },
  ]);

  const activeBufferRef = useRef<0 | 1>(0);
  const activeUrlRef = useRef<string | null>(imageUrl || null);
  const reqSeqRef = useRef<number>(0);
  const aliveRef = useRef<boolean>(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const targetUrl = imageUrl ? imageUrl.trim() : null;
    if (targetUrl === activeUrlRef.current) return;

    const currentReq = ++reqSeqRef.current;

    // If targetUrl is empty/null, smoothly fade out both buffers into the obsidian canvas
    if (!targetUrl) {
      activeUrlRef.current = null;
      setLayers(([l0, l1]) => [
        { ...l0, opacity: 0 },
        { ...l1, opacity: 0 },
      ]);
      return;
    }

    // Preload & decode image in background before initiating crossfade
    const img = new Image();
    img.src = targetUrl;

    const startCrossfade = () => {
      if (!aliveRef.current || reqSeqRef.current !== currentReq) return;

      activeUrlRef.current = targetUrl;
      const currentActive = activeBufferRef.current;
      const nextBuffer = currentActive === 0 ? 1 : 0;

      // Step 1: Assign new image URL to nextBuffer while keeping opacity at 0
      setLayers(prev => {
        const next = [...prev] as [typeof prev[0], typeof prev[1]];
        next[nextBuffer] = { url: targetUrl, opacity: 0 };
        return next;
      });

      // Step 2: Next frame, crossfade! Next buffer to 0.35, current active buffer to 0
      requestAnimationFrame(() => {
        if (!aliveRef.current || reqSeqRef.current !== currentReq) return;
        requestAnimationFrame(() => {
          if (!aliveRef.current || reqSeqRef.current !== currentReq) return;
          setLayers(prev => {
            const next = [...prev] as [typeof prev[0], typeof prev[1]];
            next[nextBuffer] = { url: targetUrl, opacity: 0.35 };
            next[currentActive] = { ...next[currentActive], opacity: 0 };
            return next;
          });
          activeBufferRef.current = nextBuffer;
        });
      });
    };

    if (typeof img.decode === 'function') {
      img.decode().then(startCrossfade).catch(startCrossfade);
    } else {
      img.onload = startCrossfade;
      img.onerror = startCrossfade;
    }
  }, [imageUrl, gameId]);

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
      {/* Buffer Layer 0 */}
      <div
        className="absolute -inset-12 bg-cover bg-center filter blur-3xl saturate-150 scale-110 transition-opacity duration-700 ease-out will-change-[opacity]"
        style={{
          backgroundImage: layers[0].url ? `url("${layers[0].url}")` : undefined,
          opacity: layers[0].opacity,
        }}
      />
      {/* Buffer Layer 1 */}
      <div
        className="absolute -inset-12 bg-cover bg-center filter blur-3xl saturate-150 scale-110 transition-opacity duration-700 ease-out will-change-[opacity]"
        style={{
          backgroundImage: layers[1].url ? `url("${layers[1].url}")` : undefined,
          opacity: layers[1].opacity,
        }}
      />
      {/* Atmospheric Vignette Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#08090c]/65 via-[#08090c]/75 to-[#08090c]/95" />
    </div>
  );
};

export const App: React.FC = () => {
  const [games, setGames] = useState<Game[]>(() => libraryManager.getSavedGames());
  const [currentFilter, setCurrentFilter] = useState<GameSource | 'all' | 'favorites'>('all');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [hardware, setHardware] = useState<HardwareState>(hardwareService.getState());
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const saved = localStorage.getItem('allydeck_settings_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          layout: {
            ...DEFAULT_SETTINGS.layout,
            ...(parsed.layout || {}),
          },
          fse: {
            ...DEFAULT_SETTINGS.fse,
            ...(parsed.fse || {}),
          },
          scanner: {
            ...DEFAULT_SETTINGS.scanner,
            ...(parsed.scanner || {}),
          },
          metadata: {
            ...DEFAULT_SETTINGS.metadata,
            ...(parsed.metadata || {}),
          },
        };
      }
      return DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  // Modal States
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState<boolean>(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [selectedGameForDetails, setSelectedGameForDetails] = useState<Game | null>(null);

  // Scanning State
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanStatus, setScanStatus] = useState<string>('');

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(fseService.isFullscreen());

  // Launch transition overlay — splash first, then hand off and suspend shell
  const [launchingGame, setLaunchingGame] = useState<Game | null>(null);
  const [launchStatusText, setLaunchStatusText] = useState<string>('Preparing…');
  const [playingGame, setPlayingGame] = useState<Game | null>(null);
  const [playStartedAt, setPlayStartedAt] = useState<number>(0);
  const [showNowPlayingOverlay, setShowNowPlayingOverlay] = useState<boolean>(false);
  const launcherSuspendedRef = useRef(false);

  // Subscribe to hardware updates
  useEffect(() => {
    return hardwareService.subscribe((state) => {
      setHardware(state);
    });
  }, []);

  // Synchronize fullscreen state from Electron backend or browser
  useEffect(() => {
    fseService.getFullscreenState().then((fs) => {
      setIsFullscreen(fs);
    });

    const handleFullscreenChange = () => {
      fseService.getFullscreenState().then((fs) => {
        setIsFullscreen(fs);
      });
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('resize', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('resize', handleFullscreenChange);
    };
  }, []);

  // Bring AllyDeck back when user returns from a suspended game session
  useEffect(() => {
    const onFocus = () => {
      if (!launcherSuspendedRef.current) return;
      if (launchingGame) return;
      // Only restore when we have focus again (visibility alone can flap)
      if (typeof document.hasFocus === 'function' && !document.hasFocus()) return;
      launcherSuspendedRef.current = false;
      if (settings.fse.restoreOnExit) {
        resumeLauncher().catch(() => {});
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [launchingGame, settings.fse.restoreOnExit]);

  // Keep Now Playing in sync if watchdog auto-ends (PID died)
  useEffect(() => {
    if (!playingGame) return;
    const id = window.setInterval(() => {
      if (!processWatchdog.isPlaying()) {
        setPlayingGame(null);
        setPlayStartedAt(0);
        setShowNowPlayingOverlay(false);
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [playingGame]);

  // Sync sound settings and master volume
  useEffect(() => {
    soundEngine.setEnabled(settings.soundEnabled);
    soundEngine.setVolume(hardware.volume);
  }, [settings.soundEnabled, hardware.volume]);

  // Initial Drive Fetch & Real Scan
  // ref-guard: avoids double full-drive scans under React 18/19 StrictMode dev remounting
  const scanInitRef = useRef(false);
  useEffect(() => {
    if (scanInitRef.current) return;
    scanInitRef.current = true;
    const initializeLibrary = async () => {
      let activeSettings = settings;

      // 1. Query available drives dynamically
      try {
        const driveRes = await fetch('/api/drives');
        if (driveRes.ok) {
          const driveData = await driveRes.json();
          if (driveData.success && Array.isArray(driveData.drives)) {
            const detectedRoots: string[] = driveData.drives.map((d: any) => d.root);
            activeSettings = {
              ...settings,
              scanner: {
                ...settings.scanner,
                drivesToScan: detectedRoots,
              },
            };
            setSettings(activeSettings);
          }
        }
      } catch (e) {
        console.warn('Could not query drives dynamically', e);
      }

      // 1b. Offload any existing inline data:image/ URLs in localStorage to disk (/custom-artwork/...)
      try {
        const currentSaved = libraryManager.getSavedGames();
        let migratedAny = false;
        const slots: Array<'coverUrl' | 'squareCoverUrl' | 'heroUrl' | 'logoUrl'> = [
          'coverUrl',
          'squareCoverUrl',
          'heroUrl',
          'logoUrl',
        ];
        for (const g of currentSaved) {
          let updatedG: Game | null = null;
          for (const slot of slots) {
            const val = g[slot];
            if (typeof val === 'string' && val.startsWith('data:image/')) {
              try {
                const res = await fetch('/api/artwork/upload', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ gameId: g.id, slot, dataUrl: val }),
                });
                if (res.ok) {
                  const json = await res.json();
                  if (json.success && json.url) {
                    updatedG = { ...(updatedG || g), [slot]: json.url };
                  }
                }
              } catch {
                // Keep existing dataUrl if server isn't reachable
              }
            }
          }
          if (updatedG) {
            libraryManager.updateGame(updatedG);
            migratedAny = true;
          }
        }
        if (migratedAny) {
          setGames(libraryManager.getSavedGames());
        }
      } catch {
        // Ignore migration errors
      }

      // 2. Scan host system with dynamic drives
      setIsScanning(true);
      try {
        const results = await libraryManager.scanAll(activeSettings.scanner, (status) => {
          setScanStatus(status);
        });
        setGames(results);
      } catch (e) {
        console.error('Initial scan error:', e);
      } finally {
        setIsScanning(false);
      }
    };

    initializeLibrary();
  }, []);

  const triggerScan = async () => {
    setIsScanning(true);
    try {
      let activeScannerSettings = settings.scanner;
      try {
        const driveRes = await fetch('/api/drives');
        if (driveRes.ok) {
          const driveData = await driveRes.json();
          if (driveData.success && Array.isArray(driveData.drives)) {
            const detectedRoots: string[] = driveData.drives.map((d: any) => d.root);
            const mergedDrives = Array.from(new Set([...(settings.scanner.drivesToScan || []), ...detectedRoots]));
            activeScannerSettings = {
              ...settings.scanner,
              drivesToScan: mergedDrives,
            };
            setSettings({
              ...settings,
              scanner: activeScannerSettings,
            });
          }
        }
      } catch (e) {
        console.warn('Could not refresh drives before scan', e);
      }

      const results = await libraryManager.scanAll(activeScannerSettings, (status) => {
        setScanStatus(status);
      });
      setGames(results);
    } catch (e) {
      console.error('Scan error:', e);
    } finally {
      setIsScanning(false);
    }
  };

  const handleUpdateSettings = (newSettings: AppSettings) => {
    setSettings(newSettings);
    localStorage.setItem('allydeck_settings_v1', JSON.stringify(newSettings));
  };

  // Library Sorting Mode
  const [sortOrder, setSortOrder] = useState<SortOrder>(() => {
    return (localStorage.getItem('allydeck_sort_order') as SortOrder) || 'recent';
  });

  const cycleSortOrder = useCallback(() => {
    soundEngine.playNavMove();
    const orderList: SortOrder[] = ['recent', 'playtime', 'alphabetical', 'added'];
    setSortOrder((prev) => {
      const nextIdx = (orderList.indexOf(prev) + 1) % orderList.length;
      const next = orderList[nextIdx];
      try {
        localStorage.setItem('allydeck_sort_order', next);
      } catch {}
      return next;
    });
    setFocusedIndex(0);
  }, []);

  // Filter, Search & Sort Games
  const filteredGames = useMemo(() => {
    let list = games;
    if (currentFilter === 'favorites') {
      list = list.filter((g) => g.isFavorite);
    } else if (currentFilter !== 'all') {
      list = list.filter((g) => g.source === currentFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((g) => 
        g.title.toLowerCase().includes(q) ||
        g.developer?.toLowerCase().includes(q) ||
        g.genres?.some((genre) => genre.toLowerCase().includes(q))
      );
    }

    // Apply Active Sort Mode
    const sorted = [...list];
    if (sortOrder === 'recent') {
      sorted.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0));
    } else if (sortOrder === 'playtime') {
      sorted.sort((a, b) => (b.playTimeMinutes || 0) - (a.playTimeMinutes || 0));
    } else if (sortOrder === 'alphabetical') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    } else if (sortOrder === 'added') {
      sorted.sort((a, b) => {
        const timeA = a.id.startsWith('manual_') ? parseInt(a.id.split('_')[1] || '0', 10) : 0;
        const timeB = b.id.startsWith('manual_') ? parseInt(b.id.split('_')[1] || '0', 10) : 0;
        return timeB - timeA;
      });
    }

    return sorted;
  }, [games, currentFilter, searchQuery, sortOrder]);

  // Ensure focused index is within bounds
  useEffect(() => {
    if (focusedIndex >= filteredGames.length && filteredGames.length > 0) {
      setFocusedIndex(0);
    }
  }, [filteredGames.length, focusedIndex]);

  const activeGame = filteredGames[focusedIndex] || null;
  const isNowPlayingOverlayActive = Boolean(playingGame && !launchingGame && showNowPlayingOverlay);
  const enrichedIdsRef = useRef<Set<string>>(new Set());

  // Automatically enrich activeGame metadata (Steam, GOG, Epic, etc.) if developer/publisher/summary are missing
  useEffect(() => {
    if (!activeGame) return;
    const needsMeta =
      !activeGame.developer ||
      activeGame.developer === 'Unknown' ||
      !activeGame.publisher ||
      activeGame.publisher === 'Unknown' ||
      !activeGame.summary;
    if (!needsMeta) return;
    if (enrichedIdsRef.current.has(activeGame.id)) return;

    const targetId = activeGame.id;
    const targetTitle = activeGame.title;

    const timer = window.setTimeout(async () => {
      enrichedIdsRef.current.add(targetId);
      try {
        const svc = new SteamGridDbService(settings.metadata.steamGridDbApiKey, {
          rawgKey: settings.metadata.rawgApiKey,
          igdbClientId: settings.metadata.igdbClientId,
          igdbClientSecret: settings.metadata.igdbClientSecret,
          theGamesDbKey: settings.metadata.theGamesDbApiKey,
        });
        const res = await svc.searchFullAssetsMultiSource(targetTitle);
        if (!res.metadata && res.covers.length === 0) return;
        const latestSaved = libraryManager.getSavedGames().find((g) => g.id === targetId) || activeGame;
        const m = res.metadata;
        const dev = (latestSaved.developer && latestSaved.developer !== 'Unknown') ? latestSaved.developer : m?.developer;
        const pub = (latestSaved.publisher && latestSaved.publisher !== 'Unknown') ? latestSaved.publisher : (m?.publisher || m?.developer || dev);
        const updatedGame: Game = {
          ...latestSaved,
          developer: dev || latestSaved.developer,
          publisher: pub || latestSaved.publisher,
          releaseDate: latestSaved.releaseDate || m?.releaseDate,
          summary: latestSaved.summary || m?.summary,
          rating: latestSaved.rating || m?.rating,
          ratingDesc: latestSaved.ratingDesc || m?.ratingDesc,
          genres: (latestSaved.genres && latestSaved.genres.length > 0) ? latestSaved.genres : (m?.genres || []),
          coverUrl: latestSaved.coverUrl || m?.coverUrl || res.covers[0]?.url,
          squareCoverUrl: latestSaved.squareCoverUrl,
          heroUrl: latestSaved.heroUrl || m?.heroUrl || res.heroes[0]?.url,
          logoUrl: latestSaved.logoUrl || m?.logoUrl || res.logos[0]?.url,
        };
        const updatedList = libraryManager.updateGame(updatedGame);
        setGames(updatedList);
      } catch {
        // Ignore transient network errors
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [activeGame, settings.metadata]);
  // Automatically fetch HowLongToBeat completion times if not yet cached on activeGame
  const enrichedHltbIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeGame || activeGame.hltb) return;
    if (enrichedHltbIdsRef.current.has(activeGame.id)) return;

    const targetId = activeGame.id;
    const targetTitle = activeGame.title;

    const timer = window.setTimeout(async () => {
      enrichedHltbIdsRef.current.add(targetId);
      try {
        const hltb = await fetchGameHltb(targetTitle);
        if (hltb) {
          const latestSaved = libraryManager.getSavedGames().find((g) => g.id === targetId) || activeGame;
          const updatedGame: Game = {
            ...latestSaved,
            hltb,
          };
          const updatedList = libraryManager.updateGame(updatedGame);
          setGames(updatedList);
        }
      } catch {
        // Ignore transient network errors
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [activeGame]);

  // Actions
  const handleEndPlaySession = useCallback(() => {
    processWatchdog.endSession();
    setPlayingGame(null);
    setPlayStartedAt(0);
    setShowNowPlayingOverlay(false);
    launcherSuspendedRef.current = false;
    resumeLauncher().catch(() => {});
  }, []);

  const handleResumeRunningGame = useCallback(async () => {
    setShowNowPlayingOverlay(false);
    if (settings.fse.suspendLauncherOnGame) {
      launcherSuspendedRef.current = true;
      await suspendLauncher();
    }
  }, [settings.fse.suspendLauncherOnGame]);

  const handleLaunchGame = useCallback((game: Game) => {
    if (launchingGame) return;
    if (playingGame) {
      if (playingGame.id === game.id) {
        handleResumeRunningGame();
      }
      return;
    }
    if (!isAppInputActive()) return;
    soundEngine.playLaunch();
    setIsDetailModalOpen(false);
    setIsQuickMenuOpen(false);
    setIsKeyboardOpen(false);
    setLaunchStatusText('Preparing…');
    setLaunchingGame(game);
  }, [launchingGame, playingGame, handleResumeRunningGame]);

  useEffect(() => {
    if (!launchingGame) return;

    let cancelled = false;
    const game = launchingGame;
    const shouldSuspend = settings.fse.suspendLauncherOnGame;

    const run = async () => {
      setLaunchStatusText('Preparing…');
      await sleep(1200);
      if (cancelled) return;

      setLaunchStatusText('Starting game…');
      const result = await processWatchdog.launchGame(game, (exitedGame, minutes) => {
        const updated = libraryManager.recordPlaySession(exitedGame.id, minutes);
        setGames(updated);
        setPlayingGame(null);
        setPlayStartedAt(0);
        setShowNowPlayingOverlay(false);
      });

      if (cancelled) return;

      if (!result.success) {
        setLaunchStatusText(result.error || 'Launch failed');
        await sleep(1400);
        if (!cancelled) {
          setLaunchingGame(null);
          setLaunchStatusText('Preparing…');
        }
        return;
      }

      const session = processWatchdog.getSession();
      setPlayingGame(game);
      setPlayStartedAt(session?.startedAt ?? Date.now());
      setShowNowPlayingOverlay(true);

      setLaunchStatusText('Opening game…');
      await sleep(900);
      if (cancelled) return;

      if (shouldSuspend) {
        setLaunchStatusText('Handing off…');
        launcherSuspendedRef.current = true;
        await suspendLauncher();
        await sleep(250);
      }

      if (!cancelled) {
        setLaunchingGame(null);
        setLaunchStatusText('Preparing…');
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [launchingGame, settings.fse.suspendLauncherOnGame]);

  const handleToggleFavorite = useCallback((gameId: string) => {
    const updated = libraryManager.toggleFavorite(gameId);
    setGames(updated);
  }, []);

  const handleUpdateGame = useCallback((updatedGame: Game) => {
    const updated = libraryManager.updateGame(updatedGame);
    setGames(updated);
    const saved = updated.find((g) => g.id === updatedGame.id) || updatedGame;
    setSelectedGameForDetails({ ...saved });
  }, []);

  const handleHideGame = useCallback((gameId: string) => {
    const updated = gameId.startsWith('manual_')
      ? libraryManager.removeGame(gameId)
      : libraryManager.hideGame(gameId);
    setGames(updated);
    setIsDetailModalOpen(false);
    setSelectedGameForDetails(null);
  }, []);

  const handlePickAndAddGame = useCallback(async () => {
    try {
      soundEngine.playSelect();
      const res = await fetch('/api/browse-file', { method: 'POST' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && data.path) {
        soundEngine.playSuccess();
        const newGame = libraryManager.addManualGame(data.path);
        const updated = libraryManager.getSavedGames();
        setGames(updated);
        const idx = updated.findIndex((g) => g.id === newGame.id);
        if (idx >= 0) setFocusedIndex(idx);
        setSelectedGameForDetails(newGame);
        setIsDetailModalOpen(true);
      }
    } catch (e) {
      console.error('Failed to add manual game via browse-file', e);
    }
  }, []);

  const handleToggleFullscreen = async () => {
    const fs = await fseService.toggleFullscreen();
    setIsFullscreen(fs);
  };

  // Category Tab Cycling
  const filterList: (GameSource | 'all' | 'favorites')[] = [
    'all', 'favorites', 'steam', 'epic', 'xbox', 'gog', 'emulator', 'sideload'
  ];

  const cycleTab = (direction: 'next' | 'prev') => {
    const curIdx = filterList.indexOf(currentFilter);
    let nextIdx = direction === 'next' ? curIdx + 1 : curIdx - 1;
    if (nextIdx >= filterList.length) nextIdx = 0;
    if (nextIdx < 0) nextIdx = filterList.length - 1;
    setCurrentFilter(filterList[nextIdx]);
    setFocusedIndex(0);
  };

  const getGridCols = useCallback(() => {
    if (settings.layout?.mode !== 'grid') return 1;
    if (!settings.layout.columnsAuto) return settings.layout.manualColumns || 5;
    const w = window.innerWidth;
    const size = settings.layout.cardSize || 'M';
    const isSquare = settings.layout.cardShape === 'square';

    if (isSquare) {
      if (size === 'S') {
        if (w >= 1024) return 8;
        if (w >= 768) return 6;
        if (w >= 640) return 4;
        return 3;
      } else if (size === 'L') {
        if (w >= 1024) return 4;
        if (w >= 768) return 3;
        if (w >= 640) return 2;
        return 2;
      } else {
        if (w >= 1024) return 6;
        if (w >= 768) return 5;
        if (w >= 640) return 3;
        return 2;
      }
    } else {
      if (size === 'S') {
        if (w >= 1024) return 10;
        if (w >= 768) return 8;
        if (w >= 640) return 6;
        return 4;
      } else if (size === 'L') {
        if (w >= 1024) return 5;
        if (w >= 768) return 4;
        if (w >= 640) return 3;
        return 2;
      } else {
        if (w >= 1024) return 7;
        if (w >= 768) return 6;
        if (w >= 640) return 4;
        return 3;
      }
    }
  }, [settings.layout]);

  // 100% Gamepad Spatial Navigation Hook
  useGamepadNav({
    onNavigateLeft: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        setFocusedIndex((prev) => Math.max(0, prev - 1));
      }
    },
    onNavigateRight: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        setFocusedIndex((prev) => Math.min(filteredGames.length - 1, prev + 1));
      }
    },
    onNavigateUp: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        if (settings.layout?.mode === 'grid') {
          const cols = getGridCols();
          if (focusedIndex >= cols) {
            setFocusedIndex((prev) => Math.max(0, prev - cols));
          }
        }
      }
    },
    onNavigateDown: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        if (settings.layout?.mode === 'grid') {
          const cols = getGridCols();
          if (focusedIndex + cols < filteredGames.length) {
            setFocusedIndex((prev) => Math.min(filteredGames.length - 1, prev + cols));
          }
        }
      }
    },
    onButtonA: () => {
      if (launchingGame) return;
      if (isNowPlayingOverlayActive) {
        handleResumeRunningGame();
        return;
      }
      if (isQuickMenuOpen || isDetailModalOpen || isSettingsOpen || isKeyboardOpen) return;
      if (activeGame) {
        handleLaunchGame(activeGame);
      }
    },
    onButtonB: () => {
      if (isNowPlayingOverlayActive) {
        setShowNowPlayingOverlay(false);
        return;
      }
      if (isKeyboardOpen) setIsKeyboardOpen(false);
      else if (isDetailModalOpen) setIsDetailModalOpen(false);
      else if (isSettingsOpen) setIsSettingsOpen(false);
      else if (isQuickMenuOpen) setIsQuickMenuOpen(false);
      else if (searchQuery) setSearchQuery('');
    },
    onButtonX: () => {
      if (isQuickMenuOpen || isDetailModalOpen || isSettingsOpen || isKeyboardOpen) return;
      if (isNowPlayingOverlayActive) {
        if (playingGame) {
          setSelectedGameForDetails(playingGame);
          setIsDetailModalOpen(true);
          setShowNowPlayingOverlay(false);
        }
        return;
      }
      if (activeGame) {
        setSelectedGameForDetails(activeGame);
        setIsDetailModalOpen(true);
      }
    },
    onButtonY: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen && activeGame) {
        handleToggleFavorite(activeGame.id);
      }
    },
    onLB: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        cycleTab('prev');
      }
    },
    onRB: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        cycleTab('next');
      }
    },
    onLT: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        soundEngine.playNavMove();
        setFocusedIndex((prev) => Math.max(0, prev - 5));
      }
    },
    onRT: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        soundEngine.playNavMove();
        setFocusedIndex((prev) => Math.min(filteredGames.length - 1, prev + 5));
      }
    },
    onR3: () => {
      if (!isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen) {
        cycleSortOrder();
      }
    },
    onSelect: () => {
      if (!isDetailModalOpen && !isSettingsOpen && !isQuickMenuOpen) {
        setIsKeyboardOpen((prev) => !prev);
      }
    },
    onStart: () => {
      if (!isDetailModalOpen && !isQuickMenuOpen && !isKeyboardOpen) {
        setIsSettingsOpen((prev) => !prev);
      }
    },
    onQuickMenu: () => {
      setIsSettingsOpen(false);
      setIsDetailModalOpen(false);
      setIsKeyboardOpen(false);
      setIsQuickMenuOpen((prev) => !prev);
    },
    onOpenSettings: () => {
      setIsQuickMenuOpen(false);
      setIsDetailModalOpen(false);
      setIsKeyboardOpen(false);
      setIsSettingsOpen((prev) => !prev);
    },
    onToggleFullscreen: handleToggleFullscreen,
  }, !isQuickMenuOpen && !isDetailModalOpen && !isSettingsOpen && !isKeyboardOpen);

  const [timeStr, setTimeStr] = useState<string>('');
  useEffect(() => {
    const updateTime = () => {
      const d = new Date();
      setTimeStr(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="fixed inset-0 w-full h-full bg-[#08090c] text-[#d8dce3] flex flex-col overflow-hidden select-none">
      {/* Subtle Ambient Vignette */}
      <div className="bg-grid fixed inset-0 pointer-events-none" />

      {/* Dynamic Ambient Background Art (two-layer crossfade on focus change) */}
      <AmbientBackdrop
        gameId={activeGame?.id}
        imageUrl={activeGame ? (activeGame.heroUrl || activeGame.coverUrl) : undefined}
      />

      {/* Main Interface Shell */}
      <div className="flex-1 flex flex-col justify-between overflow-hidden relative z-10 w-full h-full min-h-0">
        {/* Top-Left Floating System & Live Battery Pill */}
        <div className="pt-2.5 px-4 md:px-6 flex items-center justify-between shrink-0 z-30 pointer-events-none">
          <div className="pointer-events-auto inline-flex items-center gap-2.5 px-3 py-1 rounded-2xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] text-xs">
            <div className="flex items-center gap-1.5 select-none">
              <span className="live-beacon" title="System Active" />
              <span className="font-display font-bold text-xs tracking-tight text-white">
                AllyDeck
              </span>
              {hardware.deviceName?.includes('Ally') && (
                <span className="inline-flex items-center justify-center font-bold rounded bg-rose-600/90 text-white px-1.5 py-0.5 text-[9.5px] leading-none">
                  ROG
                </span>
              )}
            </div>

            {(() => {
              const maxTemp = Math.max(hardware.cpuTempC || 0, hardware.gpuTempC || 0);
              if (maxTemp >= 80) {
                return (
                  <>
                    <div className="w-[1px] h-3.5 bg-white/[0.1]" />
                    <div
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-300"
                      title={`System temperature: ${maxTemp}°C`}
                    >
                      <Flame className="w-3.5 h-3.5 text-rose-400" />
                      <span className="text-[11px] font-mono font-semibold">{maxTemp}°C</span>
                    </div>
                  </>
                );
              }
              return null;
            })()}

            {hardware.hasBattery !== false && (
              <>
                <div className="w-[1px] h-3.5 bg-white/[0.1]" />
                <div className="flex items-center gap-2">
                  {hardware.isCharging ? (
                    <div className="flex items-center gap-1" title="Battery charging">
                      <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400 font-mono font-semibold">{hardware.batteryPercent}%</span>
                    </div>
                  ) : hardware.batteryPercent <= 20 ? (
                    <div
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                        hardware.batteryPercent <= 10
                          ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      }`}
                      title="Low battery"
                    >
                      <BatteryWarning className="w-3.5 h-3.5" />
                      <span className="font-mono font-semibold text-[11px]">{hardware.batteryPercent}%</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1" title={`Battery: ${hardware.batteryPercent}%`}>
                      <Battery className="w-3.5 h-3.5 text-emerald-400/85" />
                      <span className="text-white/90 font-mono font-medium">{hardware.batteryPercent}%</span>
                    </div>
                  )}

                  {hardware.supportsTdp !== false && hardware.isHandheld && (
                    <span className="text-white/60 hidden sm:inline font-mono text-[11px] border-l border-white/10 pl-2">
                      {hardware.tdpWatts}W
                    </span>
                  )}
                </div>
              </>
            )}

            {timeStr && (
              <>
                <div className="w-[1px] h-3.5 bg-white/[0.1] hidden sm:block" />
                <span className="text-[11.5px] font-medium text-white/75 font-mono hidden sm:inline">
                  {timeStr}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Live "Now Playing" Session Strip */}
        {playingGame && !launchingGame && !showNowPlayingOverlay && (
          <NowPlayingBar
            game={playingGame}
            startedAt={playStartedAt || Date.now()}
            onResume={handleResumeRunningGame}
            onStop={handleEndPlaySession}
          />
        )}

        {/* Main Content Area */}
        <main className="flex-1 px-4 md:px-6 pt-1.5 pb-1 overflow-hidden flex flex-col gap-2 max-w-full min-h-0">
          {/* Showcase Hero Stage */}
          <HeroBanner
            game={activeGame}
            onLaunch={handleLaunchGame}
            onOpenDetails={(g) => {
              setSelectedGameForDetails(g);
              setIsDetailModalOpen(true);
            }}
            onToggleFavorite={handleToggleFavorite}
            heroMode={settings.layout?.heroMode}
            playingGameId={playingGame?.id}
            onResume={handleResumeRunningGame}
            onStop={handleEndPlaySession}
            sessionStartedAt={playStartedAt}
          />

          {/* Game Carousel & Grid */}
          <GameGrid
            games={filteredGames}
            focusedIndex={focusedIndex}
            onSelectIndex={setFocusedIndex}
            onLaunchGame={handleLaunchGame}
            onOpenDetails={(g) => {
              setSelectedGameForDetails(g);
              setIsDetailModalOpen(true);
            }}
            onToggleFavorite={handleToggleFavorite}
            onOpenSearch={() => setIsKeyboardOpen(true)}
            onAddGame={handlePickAndAddGame}
            layout={settings.layout}
            playingGameId={playingGame?.id}
            showHeader={false}
          />
        </main>

        {/* Unified Bottom Floating HUD: Center Category Dock + Bottom-Right Controller Prompt Badges */}
        <div className="pb-2.5 pt-0.5 px-4 md:px-6 flex items-center justify-between gap-2.5 shrink-0 z-30">
          {/* Left balancing spacer on wide screens so the category dock stays centered */}
          <div className="hidden 2xl:block flex-1 pointer-events-none" />

          {/* Bottom-Center Category HUD Dock */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-2xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] min-w-0 max-w-full overflow-hidden mx-auto 2xl:mx-0">
            <button
              type="button"
              onClick={() => cycleTab('prev')}
              className="flex items-center opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0 pr-0.5"
              title="Previous Category (LB)"
            >
              <ControllerBadge button="LB" size="sm" />
            </button>

            <div
              className="flex items-center gap-0.5 overflow-x-auto py-0.5 scroll-smooth"
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
              {([
                { id: 'all', label: 'Library' },
                { id: 'favorites', label: 'Favorites', isFav: true },
                { id: 'steam', label: 'Steam' },
                { id: 'epic', label: 'Epic' },
                { id: 'xbox', label: 'Game Pass' },
                { id: 'gog', label: 'GOG' },
                { id: 'emulator', label: 'Emulation' },
                { id: 'sideload', label: 'Local' },
              ] as const).map((tab) => {
                const isActive = currentFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playNavMove();
                      setCurrentFilter(tab.id);
                      setFocusedIndex(0);
                    }}
                    className={`px-2.5 py-0.5 rounded-xl text-[11.5px] whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                      isActive
                        ? 'text-white font-semibold bg-white/[0.1] border border-white/[0.14] shadow-sm'
                        : 'text-white/45 font-medium hover:text-white/85 hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    {isActive && !('isFav' in tab && tab.isFav) && (
                      <span className="w-1.5 h-3 rounded-full bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.85)] shrink-0" />
                    )}
                    {'isFav' in tab && tab.isFav && (
                      <Heart className={`w-3 h-3 shrink-0 ${isActive ? 'fill-rose-500 text-rose-500' : 'text-rose-500/70'}`} />
                    )}
                    <span>{tab.label}</span>
                    {isActive && (
                      <span className="font-mono text-[10px] px-1.5 py-[0.5px] rounded-full bg-white/15 text-white/90">
                        {filteredGames.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => cycleTab('next')}
              className="flex items-center opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0 pl-0.5"
              title="Next Category (RB)"
            >
              <ControllerBadge button="RB" size="sm" />
            </button>

            <div className="w-[1px] h-3.5 bg-white/[0.1] mx-0.5 shrink-0" />

            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playBack();
                  setSearchQuery('');
                }}
                className="px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1 hover:bg-rose-500/25 transition-colors cursor-pointer shrink-0"
                title="Clear active search filter"
              >
                <span className="max-w-[80px] truncate">"{searchQuery}"</span>
                <X className="w-3 h-3 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playDrawer();
                  setIsKeyboardOpen(true);
                }}
                className="p-1 rounded-lg text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                title="Search library"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handlePickAndAddGame}
              className="p-1 rounded-lg text-emerald-400/80 hover:text-emerald-300 hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              title="Add local game (.exe or .lnk)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playDrawer();
                setIsSettingsOpen(true);
              }}
              className="p-1 rounded-lg text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              title="Open Settings (View)"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playDrawer();
                setIsQuickMenuOpen(true);
              }}
              className="p-1 rounded-lg text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              title="Performance & Hardware (Menu)"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Bottom-Right Small Controller Prompt Badges Pill (always visible) */}
          <div className="hidden md:flex flex-1 justify-end shrink-0">
            <div className="inline-flex items-center gap-2.5 px-3 py-1 rounded-2xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] text-[11px] text-white/70">
              <button
                type="button"
                onClick={() => activeGame && handleLaunchGame(activeGame)}
                className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Launch selected game (A)"
              >
                <ControllerBadge button="A" size="sm" />
                <span className="font-semibold text-white/90">
                  {playingGame && activeGame?.id === playingGame.id ? 'Resume' : 'Play'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeGame) {
                    setSelectedGameForDetails(activeGame);
                    setIsDetailModalOpen(true);
                  }
                }}
                className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Open Game Details (X)"
              >
                <ControllerBadge button="X" size="sm" />
                <span>Details</span>
              </button>

              <button
                type="button"
                onClick={() => activeGame && handleToggleFavorite(activeGame.id)}
                className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Toggle Favorite (Y)"
              >
                <ControllerBadge button="Y" size="sm" />
                <span>Fav</span>
              </button>

              <button
                type="button"
                onClick={cycleSortOrder}
                className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Cycle Sort Order (Right Stick)"
              >
                <ControllerBadge button="RS" size="sm" />
                <span>{SORT_LABELS[sortOrder] || 'Sort'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="hidden lg:flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Settings (View)"
              >
                <ControllerBadge button="View" size="sm" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => setIsQuickMenuOpen(true)}
                className="hidden xl:flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                title="Performance Drawer (Menu)"
              >
                <ControllerBadge button="Menu" size="sm" />
                <span>Perf</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ROG Command Center Overlay (QAM) */}
      <QuickAccessMenu
        isOpen={isQuickMenuOpen}
        onClose={() => setIsQuickMenuOpen(false)}
        hardware={hardware}
        onSetTdpProfile={(p) => hardwareService.setTdpProfile(p)}
        onSetTdpWatts={(w) => hardwareService.setTdpWatts(w)}
        onSetRefreshRate={(hz) => hardwareService.setRefreshRate(hz)}
        onSetVolume={(v) => hardwareService.setVolume(v)}
        onSetBrightness={(b) => hardwareService.setBrightness(b)}
        onToggleFullscreen={handleToggleFullscreen}
        isFullscreen={isFullscreen}
      />

      {/* Game Detail & SteamGridDB Cover Picker Modal */}
      <GameDetailModal
        game={(selectedGameForDetails && games.find((g) => g.id === selectedGameForDetails.id)) || selectedGameForDetails}
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        onLaunch={handleLaunchGame}
        onToggleFavorite={handleToggleFavorite}
        onUpdateGame={handleUpdateGame}
        onHideGame={handleHideGame}
        steamGridDbKey={settings.metadata.steamGridDbApiKey}
        metadataSettings={settings.metadata}
        hardware={hardware}
        cardShape={settings.layout?.cardShape || 'vertical'}
      />

      {/* Settings & Windows FSE Shell Configuration Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onRescanLibrary={triggerScan}
        onAddManualGame={handlePickAndAddGame}
        isScanning={isScanning}
        scanStatus={scanStatus}
      />

      {/* On-Screen Gamepad Search Keyboard */}
      <VirtualKeyboard
        isOpen={isKeyboardOpen}
        onClose={() => setIsKeyboardOpen(false)}
        query={searchQuery}
        onChangeQuery={setSearchQuery}
        onSearchSubmit={() => setIsKeyboardOpen(false)}
      />

      <LaunchOverlay game={launchingGame} statusText={launchStatusText} />
      {playingGame && !launchingGame && showNowPlayingOverlay ? (
        <NowPlayingOverlay
          game={playingGame}
          startedAt={playStartedAt || Date.now()}
          onResume={handleResumeRunningGame}
          onMinimizeToLibrary={() => setShowNowPlayingOverlay(false)}
          onOpenDetails={() => {
            setSelectedGameForDetails(playingGame);
            setIsDetailModalOpen(true);
            setShowNowPlayingOverlay(false);
          }}
          onEndSession={handleEndPlaySession}
        />
      ) : null}
    </div>
  );
};
