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

import { TopNav } from './components/TopNav';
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
import { SteamGridDbService } from './services/metadata/steamGridDb';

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

const AMBIENT_CROSSFADE_MS = 700;

/**
 * Fullscreen "Ambient Key Art Bloom" for the focused game.
 * Uses two stacked image layers with an opacity crossfade instead of remounting
 * a fullscreen blur-3xl layer on every focus change (remount = hard cut + full re-raster).
 */
const AmbientBackdrop: React.FC<{ gameId: string | undefined; imageUrl: string | undefined }> = ({
  gameId,
  imageUrl,
}) => {
  const [curr, setCurr] = useState<{ id?: string; url?: string; shown: boolean }>(() => ({
    id: gameId,
    url: imageUrl,
    shown: Boolean(imageUrl),
  }));
  const [prev, setPrev] = useState<{ url?: string } | null>(null);
  const currRef = useRef(curr);
  currRef.current = curr;
  const aliveRef = useRef(true);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    aliveRef.current = true;
    const timers = timersRef.current;
    return () => {
      aliveRef.current = false;
      timers.forEach(t => window.clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    const current = currRef.current;
    if (imageUrl === current.url && gameId === current.id) return;

    const oldUrl = current.url;
    if (!aliveRef.current) return;
    setPrev(oldUrl ? { url: oldUrl } : null);
    setCurr({ id: gameId, url: imageUrl, shown: false });

    // Double rAF: guarantee the hidden outgoing layer is painted at opacity 0
    // before we flip the incoming layer's opacity target on.
    timersRef.current.push(window.setTimeout(() => {
      if (!aliveRef.current) return;
      requestAnimationFrame(() => {
        if (!aliveRef.current) return;
        setCurr({ id: gameId, url: imageUrl, shown: true });
        timersRef.current.push(window.setTimeout(() => {
          if (aliveRef.current) setPrev(null);
        }, AMBIENT_CROSSFADE_MS + 60));
      });
    }, 32));
  }, [imageUrl, gameId]);

  if (prev === null && !curr.url) return null;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-100 transition-opacity duration-700 ease-out z-0">
      {prev?.url ? (
        <div
          className="absolute -inset-12 bg-cover bg-center filter blur-3xl saturate-150 opacity-35 scale-110 transition-opacity duration-700 ease-out"
          style={{ backgroundImage: `url("${prev.url}")` }}
          onTransitionEnd={() => setPrev(null)}
        />
      ) : null}
      {curr.url ? (
        <div
          key={curr.id}
          className={`absolute -inset-12 bg-cover bg-center filter blur-3xl saturate-150 scale-110 transition-opacity duration-700 ease-out ${curr.shown ? 'opacity-35' : 'opacity-0'}`}
          style={{ backgroundImage: `url("${curr.url}")` }}
        />
      ) : null}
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
        {/* Top Navigation Bar */}
        <TopNav
          currentFilter={currentFilter}
          onSelectFilter={(f) => {
            setCurrentFilter(f);
            setFocusedIndex(0);
          }}
          hardware={hardware}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenQuickMenu={() => setIsQuickMenuOpen(true)}
          onOpenSearch={() => setIsKeyboardOpen(true)}
          onChangeSearch={setSearchQuery}
          onAddGame={handlePickAndAddGame}
          searchQuery={searchQuery}
          gameCount={games.length}
          sortOrder={sortOrder}
          onCycleSort={cycleSortOrder}
        />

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
        <main className="flex-1 px-4 md:px-6 py-1.5 overflow-hidden flex flex-col gap-2 max-w-full min-h-0">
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
          />
        </main>

        {/* Switch 2 Floating System Dock & Console Gamepad Legend */}
        <footer className="h-11 px-4 md:px-6 flex items-center justify-between text-xs text-white/65 bg-[#08090c]/90 backdrop-blur-2xl border-t border-white/[0.06] shrink-0 z-20 select-none">
          {/* Left: Gamepad Action Deck */}
          <div className="flex items-center gap-3.5 sm:gap-5">
            <button
              type="button"
              onClick={() => activeGame && handleLaunchGame(activeGame)}
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="A" size="sm" />
              <span className="font-semibold text-white/95">
                {playingGame && activeGame?.id === playingGame.id ? 'Resume' : 'Start'}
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
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="X" size="sm" />
              <span className="text-white/75">Details & Art</span>
            </button>
            <button
              type="button"
              onClick={() => activeGame && handleToggleFavorite(activeGame.id)}
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="Y" size="sm" />
              <span className="text-white/75">Favorite</span>
            </button>
            <div className="hidden sm:flex items-center gap-1.5">
              <div className="flex items-center gap-0.5">
                <ControllerBadge button="LB" size="sm" />
                <ControllerBadge button="RB" size="sm" />
              </div>
              <span className="text-white/65">Category</span>
            </div>
            <button
              type="button"
              onClick={cycleSortOrder}
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="RS" size="sm" />
              <span className="text-white/65">Sort</span>
            </button>
          </div>

          {/* Center/Right: Switch 2 Quick Applet Pill Dock & System Prompts */}
          <div className="flex items-center gap-3 sm:gap-4">
            {/* Quick Tile Mode Toggle Pill (Switch 1:1 vs Poster 2:3) */}
            <div className="hidden md:flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playSelect();
                  handleUpdateSettings({
                    ...settings,
                    layout: {
                      ...settings.layout,
                      cardShape: settings.layout.cardShape === 'square' ? 'vertical' : 'square',
                    },
                  });
                }}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold text-sky-300 hover:bg-sky-400/15 transition-colors cursor-pointer"
                title="Switch between 1:1 Square Tiles and 2:3 Vertical Posters"
              >
                {settings.layout?.cardShape === 'square' ? '1:1 Square Tiles' : '2:3 Posters'}
              </button>
              <span className="w-[1px] h-3 bg-white/10" />
              <button
                type="button"
                onClick={() => {
                  soundEngine.playSelect();
                  const nextHero =
                    settings.layout.heroMode === 'on'
                      ? 'compact'
                      : settings.layout.heroMode === 'compact'
                        ? 'off'
                        : 'on';
                  handleUpdateSettings({
                    ...settings,
                    layout: {
                      ...settings.layout,
                      heroMode: nextHero,
                    },
                  });
                }}
                className="px-2 py-0.5 rounded-full text-[11px] font-medium text-white/70 hover:text-white transition-colors cursor-pointer"
                title="Cycle Hero Stage size (Full / Compact / Off)"
              >
                Hero: {settings.layout?.heroMode === 'compact' ? 'Compact' : settings.layout?.heroMode === 'off' ? 'Off' : 'Full'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="View" size="sm" />
              <span className="text-white/70">Settings</span>
            </button>
            <button
              type="button"
              onClick={() => setIsQuickMenuOpen(true)}
              className="flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="Menu" size="sm" />
              <span className="text-white/70">Performance</span>
            </button>
            <div className="hidden lg:flex items-center text-[11px] text-white/45 border-l border-white/[0.08] pl-3.5">
              <span>{hardware?.deviceName || (hardware?.isHandheld ? 'Handheld PC' : 'Desktop PC')}</span>
            </div>
          </div>
        </footer>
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
