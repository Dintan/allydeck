import React, { useState, useEffect, useMemo } from 'react';
import { Game, HardwareState, MetadataSettings } from '../types';
import { 
  X, Heart, Image, Check, RefreshCw, Terminal, EyeOff, Trash2,
  Battery, BatteryCharging, BatteryWarning, Flame, Play,
  Star, Layers, Link as LinkIcon, FileText, Save, CheckCircle2, Clock,
  Search, Calendar, Tag, Upload
} from 'lucide-react';
import { ControllerBadge } from './ControllerBadge';
import { SteamGridDbService, SteamGridImage, ScrapedGameMetadata } from '../services/metadata/steamGridDb';
import { isCloseTitleMatch } from '../utils/titleMatch';
import { isAppInputActive } from '../hooks/inputGate';
import { soundEngine } from '../services/sound/soundEngine';
import { fetchGameHltb, searchHltbCandidates, setHltbSessionCache } from '../services/metadata/howLongToBeat';

interface GameDetailModalProps {
  game: Game | null;
  isOpen: boolean;
  onClose: () => void;
  onLaunch: (game: Game) => void;
  onToggleFavorite: (gameId: string) => void;
  onUpdateGame: (updatedGame: Game) => void;
  onHideGame: (gameId: string) => void;
  steamGridDbKey: string;
  metadataSettings?: MetadataSettings;
  hardware?: HardwareState;
  cardShape?: 'vertical' | 'square';
}

export const GameDetailModal: React.FC<GameDetailModalProps> = ({
  game,
  isOpen,
  onClose,
  onLaunch,
  onToggleFavorite,
  onUpdateGame,
  onHideGame,
  steamGridDbKey,
  metadataSettings,
  hardware,
  cardShape = 'vertical',
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'covers' | 'metadata' | 'launch'>('overview');
  const [artworkSubTab, setArtworkSubTab] = useState<'covers' | 'squareCovers' | 'heroes' | 'logos'>(
    cardShape === 'square' ? 'squareCovers' : 'covers'
  );
  const [fetchedGrids, setFetchedGrids] = useState<SteamGridImage[]>([]);
  const [fetchedSquareCovers, setFetchedSquareCovers] = useState<SteamGridImage[]>([]);
  const [fetchedHeroes, setFetchedHeroes] = useState<SteamGridImage[]>([]);
  const [fetchedLogos, setFetchedLogos] = useState<SteamGridImage[]>([]);
  const [metadataCandidates, setMetadataCandidates] = useState<ScrapedGameMetadata[]>([]);
  const [isLoadingCovers, setIsLoadingCovers] = useState<boolean>(false);
  const [customArtUrl, setCustomArtUrl] = useState<string>('');
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [focusedCoverIndex, setFocusedCoverIndex] = useState<number>(0);
  const [coverFocusArea, setCoverFocusArea] = useState<'tabs' | 'grid'>('grid');
  const [overviewFocusIdx, setOverviewFocusIdx] = useState<number>(0);
  const [searchTitle, setSearchTitle] = useState<string>('');
  const [showCustomUrlInput, setShowCustomUrlInput] = useState<boolean>(false);
  const [customCoverInput, setCustomCoverInput] = useState<string>('');
  const [customExePath, setCustomExePath] = useState<string>(game?.executablePath || '');
  const [customLaunchUri, setCustomLaunchUri] = useState<string>(game?.launchUri || '');
  const [isBrowsingExe, setIsBrowsingExe] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<boolean>(false);
  const [timeStr, setTimeStr] = useState<string>('');

  // In-app destructive confirmation (replaces window.confirm, which is not
  // dismissible by gamepad and breaks the console chrome-less interaction model).
  type ConfirmAction = { mode: 'hide' | 'remove'; gameId: string; title: string };
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const confirmActionRef = React.useRef<ConfirmAction | null>(null);
  React.useEffect(() => {
    confirmActionRef.current = confirmAction;
  }, [confirmAction]);

  // Editable metadata form state
  const [editTitle, setEditTitle] = useState<string>(game?.title || '');
  const [editDeveloper, setEditDeveloper] = useState<string>(game?.developer || '');
  const [editPublisher, setEditPublisher] = useState<string>(game?.publisher || '');
  const [editReleaseDate, setEditReleaseDate] = useState<string>(game?.releaseDate || '');
  const [editRating, setEditRating] = useState<string>(game?.rating !== undefined ? String(game.rating) : '');
  const [editGenres, setEditGenres] = useState<string>(game?.genres?.join(', ') || '');
  const [editSummary, setEditSummary] = useState<string>(game?.summary || '');
  const [metadataSaveMsg, setMetadataSaveMsg] = useState<string>('');
  const [showHltbSearch, setShowHltbSearch] = useState<boolean>(false);
  const [hltbSearchQuery, setHltbSearchQuery] = useState<string>(game?.title || '');
  const [hltbCandidates, setHltbCandidates] = useState<any[]>([]);
  const [isSearchingHltb, setIsSearchingHltb] = useState<boolean>(false);
  const [hltbStatusMsg, setHltbStatusMsg] = useState<string>('');


  useEffect(() => {
    const updateTime = () => {
      const d = new Date();
      setTimeStr(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  const steamGridDb = useMemo(
    () =>
      new SteamGridDbService(steamGridDbKey, {
        rawgKey: metadataSettings?.rawgApiKey,
        igdbClientId: metadataSettings?.igdbClientId,
        igdbClientSecret: metadataSettings?.igdbClientSecret,
        theGamesDbKey: metadataSettings?.theGamesDbApiKey,
      }),
    [steamGridDbKey, metadataSettings]
  );

  const modalBodyRef = React.useRef<HTMLDivElement>(null);
  const focusedCoverElRef = React.useRef<HTMLDivElement | null>(null);
  const prevOpenGameRef = React.useRef<string | null>(null);
  const prevSyncedGameIdRef = React.useRef<string | null>(null);
  const gameRef = React.useRef<Game | null>(game);
  const overviewFocusIdxRef = React.useRef(overviewFocusIdx);
  const coverFocusAreaRef = React.useRef(coverFocusArea);
  const fetchGenRef = React.useRef(0);
  const manualEditsRef = React.useRef({
    editTitle,
    editDeveloper,
    editPublisher,
    editReleaseDate,
    editRating,
    editGenres,
    editSummary,
  });

  useEffect(() => {
    manualEditsRef.current = {
      editTitle,
      editDeveloper,
      editPublisher,
      editReleaseDate,
      editRating,
      editGenres,
      editSummary,
    };
  }, [editTitle, editDeveloper, editPublisher, editReleaseDate, editRating, editGenres, editSummary]);

  // Auto-scroll the focused cover card into view when navigating via controller
  useEffect(() => {
    if (activeTab === 'covers' && coverFocusArea === 'grid' && focusedCoverElRef.current) {
      focusedCoverElRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (activeTab === 'covers' && coverFocusArea === 'tabs' && modalBodyRef.current) {
      modalBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [focusedCoverIndex, artworkSubTab, activeTab, coverFocusArea]);

  useEffect(() => {
    overviewFocusIdxRef.current = overviewFocusIdx;
  }, [overviewFocusIdx]);

  useEffect(() => {
    coverFocusAreaRef.current = coverFocusArea;
  }, [coverFocusArea]);

  const syncFormToGame = (target: Game) => {
    const nextEdits = {
      editTitle: target.title || '',
      editDeveloper: target.developer || '',
      editPublisher: target.publisher || '',
      editReleaseDate: target.releaseDate || '',
      editRating: target.rating !== undefined ? String(target.rating) : '',
      editGenres: target.genres?.join(', ') || '',
      editSummary: target.summary || '',
    };
    manualEditsRef.current = nextEdits;
    gameRef.current = target;
    setCustomExePath(target.executablePath || '');
    setCustomLaunchUri(target.launchUri || '');
    setEditTitle(nextEdits.editTitle);
    setSearchTitle(nextEdits.editTitle);
    setEditDeveloper(nextEdits.editDeveloper);
    setEditPublisher(nextEdits.editPublisher);
    setEditReleaseDate(nextEdits.editReleaseDate);
    setEditRating(nextEdits.editRating);
    setEditGenres(nextEdits.editGenres);
    setEditSummary(nextEdits.editSummary);
    setMetadataSaveMsg('');
  };

  useEffect(() => {
    gameRef.current = game;
    if (game && prevSyncedGameIdRef.current !== game.id) {
      prevSyncedGameIdRef.current = game.id;
      syncFormToGame(game);
    } else if (game) {
      // Backfill blank form fields if background enrichment updated the active game
      if (isBlankMeta(manualEditsRef.current.editDeveloper) && game.developer) {
        manualEditsRef.current.editDeveloper = game.developer;
        setEditDeveloper(game.developer);
      }
      if (isBlankMeta(manualEditsRef.current.editPublisher) && game.publisher) {
        manualEditsRef.current.editPublisher = game.publisher;
        setEditPublisher(game.publisher);
      }
      if (isBlankMeta(manualEditsRef.current.editReleaseDate) && game.releaseDate) {
        manualEditsRef.current.editReleaseDate = game.releaseDate;
        setEditReleaseDate(game.releaseDate);
      }
      if (!manualEditsRef.current.editRating.trim() && game.rating !== undefined) {
        manualEditsRef.current.editRating = String(game.rating);
        setEditRating(String(game.rating));
      }
      if (!manualEditsRef.current.editGenres.trim() && game.genres && game.genres.length > 0) {
        manualEditsRef.current.editGenres = game.genres.join(', ');
        setEditGenres(game.genres.join(', '));
      }
      if (isBlankMeta(manualEditsRef.current.editSummary) && game.summary) {
        manualEditsRef.current.editSummary = game.summary;
        setEditSummary(game.summary);
      }
    }
  }, [game]);

  useEffect(() => {
    if (isOpen && game) {
      const gameKey = game.id;
            if (prevOpenGameRef.current !== gameKey) {
        prevOpenGameRef.current = gameKey;
        prevSyncedGameIdRef.current = gameKey;
        syncFormToGame(game);
        setHltbSearchQuery(game.title);
        setShowHltbSearch(false);
        setHltbCandidates([]);
        setHltbStatusMsg('');
        if (!game.hltb) {
          fetchGameHltb(game.title).then((h) => {
            if (h && gameRef.current && gameRef.current.id === game.id) {
              const updated = { ...gameRef.current, hltb: h };
              gameRef.current = updated;
              detailActionsRef.current.onUpdateGame(updated);
            }
          }).catch(() => {});
        }
        setArtworkSubTab(cardShape === 'square' ? 'squareCovers' : 'covers');
        setShowCustomUrlInput(false);
        setCustomCoverInput('');
        setCustomArtUrl('');
        setSaveSuccessMsg(false);
        setFetchedGrids([]);
        setFetchedSquareCovers([]);
        setFetchedHeroes([]);
        setFetchedLogos([]);
        setMetadataCandidates([]);
        setStatusMsg('');
        fetchGenRef.current += 1;
        fetchCovers(game.title, game);
      } else if ((activeTab === 'covers' || activeTab === 'metadata') && fetchedGrids.length === 0 && fetchedSquareCovers.length === 0 && fetchedHeroes.length === 0 && fetchedLogos.length === 0 && metadataCandidates.length === 0 && !isLoadingCovers) {
        fetchCovers(editTitle || searchTitle || game.title, game);
      }
    }
    if (!isOpen) {
      prevOpenGameRef.current = null;
      prevSyncedGameIdRef.current = null;
      fetchGenRef.current += 1;
    }
  }, [isOpen, game?.id, activeTab, cardShape]);


  const activeTabRef = React.useRef(activeTab);
  const artworkSubTabRef = React.useRef(artworkSubTab);
  const focusedCoverIndexRef = React.useRef(focusedCoverIndex);
  const fetchedGridsRef = React.useRef(fetchedGrids);
  const fetchedSquareCoversRef = React.useRef(fetchedSquareCovers);
  const fetchedHeroesRef = React.useRef(fetchedHeroes);
  const fetchedLogosRef = React.useRef(fetchedLogos);
  const detailActionsRef = React.useRef({ onLaunch, onToggleFavorite, onClose, onUpdateGame, onHideGame });

  useEffect(() => {
    activeTabRef.current = activeTab;
    artworkSubTabRef.current = artworkSubTab;
    focusedCoverIndexRef.current = focusedCoverIndex;
    fetchedGridsRef.current = fetchedGrids;
    fetchedSquareCoversRef.current = fetchedSquareCovers;
    fetchedHeroesRef.current = fetchedHeroes;
    fetchedLogosRef.current = fetchedLogos;
    detailActionsRef.current = { onLaunch, onToggleFavorite, onClose, onUpdateGame, onHideGame };
  });

  // Stable gamepad loop — must not restart when cover focus / asset lists change
  useEffect(() => {
    if (!isOpen) return;

    let animId = 0;
    let lastNav = 0;
    let prevButtons: boolean[] = [];

    const currentAssets = () => {
      const sub = artworkSubTabRef.current;
      if (sub === 'squareCovers') return fetchedSquareCoversRef.current;
      if (sub === 'heroes') return fetchedHeroesRef.current;
      if (sub === 'logos') return fetchedLogosRef.current;
      return fetchedGridsRef.current;
    };

    const applyFocusedArtwork = (url: string) => {
      const latest = gameRef.current;
      if (!latest) return;
      const sub = artworkSubTabRef.current;
      let updated = latest;
      if (sub === 'covers') updated = { ...latest, coverUrl: url };
      else if (sub === 'squareCovers') updated = { ...latest, squareCoverUrl: url };
      else if (sub === 'heroes') updated = { ...latest, heroUrl: url };
      else updated = { ...latest, logoUrl: url };
      gameRef.current = updated;
      detailActionsRef.current.onUpdateGame(updated);
    };

    const poll = () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gamepads.find((g) => g && g.connected);
      const now = Date.now();
      const g = gameRef.current;

      if (!isAppInputActive()) {
        if (gp) prevButtons = gp.buttons.map(() => true);
        lastNav = now;
        animId = requestAnimationFrame(poll);
        return;
      }

      if (gp && g) {
        // Confirmation card is open: it consumes A / B and blocks everything else
        if (confirmActionRef.current) {
          const bAConf = gp.buttons[0]?.pressed;
          const bBConf = gp.buttons[1]?.pressed;
          if (bAConf && !prevButtons[0]) {
            soundEngine.playSelect();
            performConfirmedHide();
          } else if (bBConf && !prevButtons[1]) {
            cancelConfirmedHide();
          }
          prevButtons = gp.buttons.map((b) => b.pressed);
          animId = requestAnimationFrame(poll);
          return;
        }

        const dUp = gp.buttons[12]?.pressed || gp.axes[1] < -0.5;
        const dDown = gp.buttons[13]?.pressed || gp.axes[1] > 0.5;
        const dLeft = gp.buttons[14]?.pressed || gp.axes[0] < -0.5;
        const dRight = gp.buttons[15]?.pressed || gp.axes[0] > 0.5;
        const bA = gp.buttons[0]?.pressed;
        const bB = gp.buttons[1]?.pressed;
        const bX = gp.buttons[2]?.pressed;
        const bY = gp.buttons[3]?.pressed;
        const bLB = gp.buttons[4]?.pressed;
        const bRB = gp.buttons[5]?.pressed;
        const bLT = gp.buttons[6]?.pressed || (gp.buttons[6]?.value !== undefined && gp.buttons[6].value > 0.4);
        const bRT = gp.buttons[7]?.pressed || (gp.buttons[7]?.value !== undefined && gp.buttons[7].value > 0.4);

        const tab = activeTabRef.current;
        const assets = currentAssets();
        const coverIdx = focusedCoverIndexRef.current;

        // Smooth Analog Stick Scrolling for Modal Content
        if (modalBodyRef.current) {
          const rStickY = gp.axes[3] !== undefined ? gp.axes[3] : 0;
          if (Math.abs(rStickY) > 0.15) {
            modalBodyRef.current.scrollTop += rStickY * 16;
          }
          if (tab !== 'covers') {
            const lStickY = gp.axes[1] !== undefined ? gp.axes[1] : 0;
            if (Math.abs(lStickY) > 0.45) {
              modalBodyRef.current.scrollTop += lStickY * 12;
            }
          }
        }

        if (now - lastNav > 200) {
          const tabs: ('overview' | 'covers' | 'metadata' | 'launch')[] = ['overview', 'covers', 'metadata', 'launch'];
          if (bLB) {
            const cur = tabs.indexOf(tab);
            setActiveTab(tabs[Math.max(0, cur - 1)]);
            soundEngine.playNavMove();
            lastNav = now;
          } else if (bRB) {
            const cur = tabs.indexOf(tab);
            setActiveTab(tabs[Math.min(tabs.length - 1, cur + 1)]);
            soundEngine.playNavMove();
            lastNav = now;
          } else if (tab === 'covers' && (bLT || bRT)) {
            // Handheld Trigger Quick-Switch: LT (previous sub-tab) / RT (next sub-tab)
            const subTabs: ('covers' | 'squareCovers' | 'heroes' | 'logos')[] = ['covers', 'squareCovers', 'heroes', 'logos'];
            const curSub = subTabs.indexOf(artworkSubTabRef.current);
            const nextSub = bLT
              ? subTabs[(curSub - 1 + subTabs.length) % subTabs.length]
              : subTabs[(curSub + 1) % subTabs.length];
            setArtworkSubTab(nextSub);
            setFocusedCoverIndex(0);
            soundEngine.playNavMove();
            lastNav = now;
          } else if (tab === 'overview') {
            if (dUp || dLeft) {
              setOverviewFocusIdx((prev) => Math.max(0, prev - 1));
              soundEngine.playNavMove();
              lastNav = now;
            } else if (dDown || dRight) {
              setOverviewFocusIdx((prev) => Math.min(4, prev + 1));
              soundEngine.playNavMove();
              lastNav = now;
            }
          } else if (tab === 'covers') {
            if (coverFocusAreaRef.current === 'tabs') {
              // Navigating horizontally across Vertical, Square, Hero, and Logo sub-tabs
              if (dLeft) {
                const subTabs: ('covers' | 'squareCovers' | 'heroes' | 'logos')[] = ['covers', 'squareCovers', 'heroes', 'logos'];
                const curSub = subTabs.indexOf(artworkSubTabRef.current);
                const nextSub = subTabs[(curSub - 1 + subTabs.length) % subTabs.length];
                setArtworkSubTab(nextSub);
                setFocusedCoverIndex(0);
                soundEngine.playNavMove();
                lastNav = now;
              } else if (dRight) {
                const subTabs: ('covers' | 'squareCovers' | 'heroes' | 'logos')[] = ['covers', 'squareCovers', 'heroes', 'logos'];
                const curSub = subTabs.indexOf(artworkSubTabRef.current);
                const nextSub = subTabs[(curSub + 1) % subTabs.length];
                setArtworkSubTab(nextSub);
                setFocusedCoverIndex(0);
                soundEngine.playNavMove();
                lastNav = now;
              } else if (dDown) {
                if (assets.length > 0) {
                  setCoverFocusArea('grid');
                  setFocusedCoverIndex(0);
                  soundEngine.playNavMove();
                  lastNav = now;
                }
              }
            } else if (assets.length > 0) {
              // Navigating inside the artwork grid
              const cols = artworkSubTabRef.current === 'heroes' ? 2 : artworkSubTabRef.current === 'logos' ? 3 : 4;
              if (dLeft) {
                setFocusedCoverIndex((prev) => Math.max(0, prev - 1));
                soundEngine.playNavMove();
                lastNav = now;
              } else if (dRight) {
                setFocusedCoverIndex((prev) => Math.min(assets.length - 1, prev + 1));
                soundEngine.playNavMove();
                lastNav = now;
              } else if (dUp) {
                const cur = focusedCoverIndexRef.current;
                if (cur < cols) {
                  // Move up from top row into the sub-tabs header!
                  setCoverFocusArea('tabs');
                  soundEngine.playNavMove();
                  lastNav = now;
                } else {
                  setFocusedCoverIndex((prev) => Math.max(0, prev - cols));
                  soundEngine.playNavMove();
                  lastNav = now;
                }
              } else if (dDown) {
                setFocusedCoverIndex((prev) => Math.min(assets.length - 1, prev + cols));
                soundEngine.playNavMove();
                lastNav = now;
              }
            }
          }
        }

        if (bA && !prevButtons[0]) {
          if (tab === 'overview') {
            if (overviewFocusIdxRef.current === 0) {
              detailActionsRef.current.onLaunch(g);
            } else if (overviewFocusIdxRef.current === 1) {
              detailActionsRef.current.onToggleFavorite(g.id);
            } else if (overviewFocusIdxRef.current === 2) {
              setActiveTab('covers');
            } else if (overviewFocusIdxRef.current === 3) {
              soundEngine.playSelect();
              fetchCovers(g.title, g);
            } else if (overviewFocusIdxRef.current === 4) {
              requestHideConfirm(g);
            }
          } else if (tab === 'covers') {
            if (coverFocusAreaRef.current === 'tabs') {
              if (assets.length > 0) {
                setCoverFocusArea('grid');
                setFocusedCoverIndex(0);
                soundEngine.playSelect();
              }
            } else if (assets[coverIdx]) {
              applyFocusedArtwork(assets[coverIdx].url);
            }
          } else {
            detailActionsRef.current.onLaunch(g);
          }
        }

        if (bX && !prevButtons[2]) {
          if (tab === 'covers') {
            // X button cycles between covers, squareCovers, heroes, and logos
            const subTabs: ('covers' | 'squareCovers' | 'heroes' | 'logos')[] = ['covers', 'squareCovers', 'heroes', 'logos'];
            const curSub = subTabs.indexOf(artworkSubTabRef.current);
            const nextSub = subTabs[(curSub + 1) % subTabs.length];
            setArtworkSubTab(nextSub);
            setFocusedCoverIndex(0);
            soundEngine.playNavMove();
          } else if (tab === 'overview') {
            soundEngine.playSelect();
            fetchCovers(g.title, g);
          }
        }

        if (bY && !prevButtons[3]) {
          detailActionsRef.current.onToggleFavorite(g.id);
        }

        if (bB && !prevButtons[1]) {
          detailActionsRef.current.onClose();
        }

        prevButtons = gp.buttons.map((b) => b.pressed);
      }

      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [isOpen]);

  function isBlankMeta(val?: string): boolean {
    if (!val) return true;
    const trimmed = val.trim();
    return !trimmed || /^(unknown|not specified|fetching\.\.\.)$/i.test(trimmed);
  }

  /** Route every hide/remove request through the in-app confirm. */
  function requestHideConfirm(target: Game): void {
    const isManual = target.source === 'sideload' || target.id.startsWith('manual_');
    setConfirmAction({
      mode: isManual ? 'remove' : 'hide',
      gameId: target.id,
      title: target.title,
    });
  }

  function performConfirmedHide(): void {
    const conf = confirmActionRef.current || confirmAction;
    if (!conf) return;
    setConfirmAction(null);
    detailActionsRef.current.onHideGame(conf.gameId);
    detailActionsRef.current.onClose();
  }

  function cancelConfirmedHide(): void {
    soundEngine.playBack();
    setConfirmAction(null);
  }

  // Gamepad + keyboard inside the confirmation card
  React.useEffect(() => {
    if (!confirmAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelConfirmedHide();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        soundEngine.playSelect();
        performConfirmedHide();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmAction]);

  const getCurrentGame = (): Game | null => {
    if (!game) return gameRef.current;
    if (gameRef.current && gameRef.current.id === game.id) {
      return gameRef.current;
    }
    return game;
  };

  function commitManualEdits(base?: Game): Game | null {
    const current = base || getCurrentGame();
    if (!current) return null;
    const m = manualEditsRef.current;
    const parsedGenres = m.editGenres
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    const parsedRating = m.editRating.trim() ? Number(m.editRating) : undefined;
    const nextTitle = m.editTitle.trim() || current.title;
    const nextDev = m.editDeveloper.trim() || current.developer;
    const nextPub = m.editPublisher.trim() || current.publisher || (m.editDeveloper.trim() || undefined);

    const committed: Game = {
      ...current,
      title: nextTitle,
      developer: nextDev,
      publisher: nextPub,
      releaseDate: m.editReleaseDate.trim() || current.releaseDate,
      rating: parsedRating !== undefined && !Number.isNaN(parsedRating) ? parsedRating : current.rating,
      genres: parsedGenres.length > 0 ? parsedGenres : current.genres,
      summary: m.editSummary.trim() || current.summary,
    };
    gameRef.current = committed;
    return committed;
  }

  async function fetchCovers(customQuery?: string, baseGame?: Game) {
    const source = baseGame || getCurrentGame();
    if (!source) return;
    const m = manualEditsRef.current;
    const useBaseDirectly = Boolean(baseGame);
    const query = (customQuery || (useBaseDirectly ? source.title : m.editTitle) || searchTitle || source.title).trim();
    if (!query) return;

    const devHint = (useBaseDirectly ? (source.developer || '') : (m.editDeveloper || source.developer || '')).trim();
    const pubHint = (useBaseDirectly ? (source.publisher || '') : (m.editPublisher || source.publisher || '')).trim();

    const requestId = ++fetchGenRef.current;
    setIsLoadingCovers(true);
    const hintSuffix = !isBlankMeta(devHint) ? ` (by ${devHint})` : !isBlankMeta(pubHint) ? ` (${pubHint})` : '';
    setStatusMsg(`Searching Steam, GOG, Epic & Community art for "${query}"${hintSuffix}...`);
    try {
      const assets = await steamGridDb.searchFullAssetsMultiSource(query, {
        developer: !isBlankMeta(devHint) ? devHint : undefined,
        publisher: !isBlankMeta(pubHint) ? pubHint : undefined,
      });
      // Ignore stale responses from older title searches or previous games
      if (requestId !== fetchGenRef.current) return;
      if (gameRef.current && gameRef.current.id !== source.id) return;

      setFetchedGrids(assets.covers);
      setFetchedSquareCovers(assets.squareCovers || []);
      setFetchedHeroes(assets.heroes);
      setFetchedLogos(assets.logos);
      if (assets.candidates && assets.candidates.length > 0) {
        setMetadataCandidates(assets.candidates);
      } else {
        setMetadataCandidates([]);
      }

      if (assets.metadata || assets.covers.length > 0 || (assets.squareCovers && assets.squareCovers.length > 0) || assets.heroes.length > 0 || assets.logos.length > 0) {
        const meta = assets.metadata;
        const latest = gameRef.current && gameRef.current.id === source.id ? gameRef.current : source;
        const liveEdits = manualEditsRef.current;
        // Always keep the user's typed/renamed title — never adopt a store's sequel guess
        const nextTitle = (customQuery || liveEdits.editTitle || latest.title || '').trim() || latest.title;
        const metaFitsQuery = !meta?.title || isCloseTitleMatch(nextTitle, meta.title);
        // Only fill in form input values if currently blank so user can inspect and choose to save
        if (isBlankMeta(liveEdits.editDeveloper) && metaFitsQuery && meta?.developer) {
          manualEditsRef.current.editDeveloper = meta.developer;
          setEditDeveloper(meta.developer);
        }
        if (isBlankMeta(liveEdits.editPublisher) && metaFitsQuery && (meta?.publisher || meta?.developer)) {
          const pubVal = meta.publisher || meta.developer || '';
          manualEditsRef.current.editPublisher = pubVal;
          setEditPublisher(pubVal);
        }
        if (isBlankMeta(liveEdits.editReleaseDate) && metaFitsQuery && meta?.releaseDate) {
          manualEditsRef.current.editReleaseDate = meta.releaseDate;
          setEditReleaseDate(meta.releaseDate);
        }
        if (!liveEdits.editRating.trim() && metaFitsQuery && meta?.rating !== undefined) {
          manualEditsRef.current.editRating = String(meta.rating);
          setEditRating(String(meta.rating));
        }
        if (!liveEdits.editGenres.trim() && metaFitsQuery && meta?.genres && meta.genres.length > 0) {
          manualEditsRef.current.editGenres = meta.genres.join(', ');
          setEditGenres(meta.genres.join(', '));
        }
        if (isBlankMeta(liveEdits.editSummary) && metaFitsQuery && meta?.summary) {
          manualEditsRef.current.editSummary = meta.summary;
          setEditSummary(meta.summary);
        }

        // Also backfill missing metadata fields on the game record itself if currently blank
        if (metaFitsQuery && meta) {
          const needsDev = isBlankMeta(latest.developer) && Boolean(meta.developer);
          const needsPub = isBlankMeta(latest.publisher) && Boolean(meta.publisher || meta.developer);
          const needsRel = isBlankMeta(latest.releaseDate) && Boolean(meta.releaseDate);
          const needsSum = isBlankMeta(latest.summary) && Boolean(meta.summary);
          const needsRat = latest.rating === undefined && meta.rating !== undefined;
          const needsGen = (!latest.genres || latest.genres.length === 0) && Boolean(meta.genres && meta.genres.length > 0);

          if (needsDev || needsPub || needsRel || needsSum || needsRat || needsGen) {
            const backfilled: Game = {
              ...latest,
              developer: needsDev ? meta.developer : latest.developer,
              publisher: needsPub ? (meta.publisher || meta.developer) : latest.publisher,
              releaseDate: needsRel ? meta.releaseDate : latest.releaseDate,
              summary: needsSum ? meta.summary : latest.summary,
              rating: needsRat ? meta.rating : latest.rating,
              ratingDesc: (!latest.ratingDesc && meta.ratingDesc) ? meta.ratingDesc : latest.ratingDesc,
              genres: needsGen ? meta.genres : latest.genres,
            };
            gameRef.current = backfilled;
            detailActionsRef.current.onUpdateGame(backfilled);
          }
        }

        setStatusMsg(
          metaFitsQuery
            ? `Found online artwork & store profiles for "${nextTitle}"${hintSuffix}. Select artwork or edit metadata below.`
            : `Found artwork for "${query}". Title kept as typed — pick artwork or save metadata as needed.`,
        );
      } else {
        setStatusMsg(`No artwork found for "${query}". Try adjusting the title or studio in Metadata.`);
      }
    } catch (e) {
      if (requestId === fetchGenRef.current) {
        setStatusMsg('Failed to query artwork databases.');
      }
    } finally {
      if (requestId === fetchGenRef.current) {
        setIsLoadingCovers(false);
      }
    }
  }

  const handleSearchHltb = async (queryToSearch?: string) => {
    const q = (queryToSearch !== undefined ? queryToSearch : hltbSearchQuery).trim();
    if (!q) return;
    setIsSearchingHltb(true);
    setHltbStatusMsg('');
    soundEngine.playSelect();
    try {
      const candidates = await searchHltbCandidates(q);
      setHltbCandidates(candidates);
      if (candidates.length === 0) {
        setHltbStatusMsg(`No matches found on HowLongToBeat for "${q}".`);
      }
    } catch {
      setHltbStatusMsg('Failed to query HowLongToBeat. Please try again.');
    } finally {
      setIsSearchingHltb(false);
    }
  };

  const handleSelectHltb = (candidate: any) => {
    const latest = getCurrentGame();
    if (!latest) return;
    const updated: Game = {
      ...latest,
      hltb: candidate,
    };
    gameRef.current = updated;
    setHltbSessionCache(latest.title, candidate);
    onUpdateGame(updated);
    soundEngine.playSelect();
    setHltbStatusMsg(`Paired with "${candidate.gameName || latest.title}" (${candidate.main}h Story · ${candidate.extra}h Extra · ${candidate.completionist}h 100%).`);
    setTimeout(() => setHltbStatusMsg(''), 4500);
  };

  const handleClearHltb = () => {
    const latest = getCurrentGame();
    if (!latest) return;
    const { hltb: _, ...rest } = latest;
    const updated: Game = { ...rest };
    gameRef.current = updated;
    setHltbSessionCache(latest.title, null);
    onUpdateGame(updated);
    soundEngine.playSelect();
    setHltbStatusMsg('Cleared HowLongToBeat pairing.');
    setTimeout(() => setHltbStatusMsg(''), 3000);
  };

  const handleApplyCandidate = (cand: ScrapedGameMetadata) => {
    const current = getCurrentGame();
    if (!current) return;
    const newTitle = cand.title || editTitle.trim() || current.title;
    const newDev = cand.developer || current.developer;
    const newPub = cand.publisher || cand.developer || current.publisher;
    const newRel = cand.releaseDate || current.releaseDate;
    const newGenres = cand.genres && cand.genres.length > 0 ? cand.genres : current.genres;
    const newSummary = cand.summary || current.summary;
    const newRating = cand.rating !== undefined ? cand.rating : current.rating;
    const newRatingDesc = cand.ratingDesc || current.ratingDesc;

    setEditTitle(newTitle);
    setSearchTitle(newTitle);
    setEditDeveloper(newDev || '');
    setEditPublisher(newPub || '');
    setEditReleaseDate(newRel || '');
    setEditRating(newRating !== undefined ? String(newRating) : '');
    setEditGenres(newGenres?.join(', ') || '');
    setEditSummary(newSummary || '');

    manualEditsRef.current = {
      editTitle: newTitle,
      editDeveloper: newDev || '',
      editPublisher: newPub || '',
      editReleaseDate: newRel || '',
      editRating: newRating !== undefined ? String(newRating) : '',
      editGenres: newGenres?.join(', ') || '',
      editSummary: newSummary || '',
    };

    const updatedGame: Game = {
      ...current,
      title: newTitle,
      developer: newDev,
      publisher: newPub,
      releaseDate: newRel,
      genres: newGenres,
      summary: newSummary,
      rating: newRating,
      ratingDesc: newRatingDesc,
      coverUrl: current.coverUrl || cand.coverUrl,
      heroUrl: current.heroUrl || cand.heroUrl,
      logoUrl: current.logoUrl || cand.logoUrl,
    };
    gameRef.current = updatedGame;
    onUpdateGame(updatedGame);
    soundEngine.playSelect();
    setMetadataSaveMsg(`Applied ${cand.provider || 'selected'} metadata profile to ${newTitle}.`);
    setTimeout(() => setMetadataSaveMsg(''), 4500);
  };

  const handleSaveManualMetadata = () => {
    const current = getCurrentGame();
    if (!current) return;
    const parsedGenres = editGenres
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    const parsedRating = editRating.trim() ? Number(editRating) : undefined;
    const nextTitle = editTitle.trim() || current.title;
    const nextDev = editDeveloper.trim() || undefined;
    const nextPub = editPublisher.trim() || (editDeveloper.trim() || undefined);

    const updatedGame: Game = {
      ...current,
      title: nextTitle,
      developer: nextDev,
      publisher: nextPub,
      releaseDate: editReleaseDate.trim() || undefined,
      rating: parsedRating,
      genres: parsedGenres.length > 0 ? parsedGenres : undefined,
      summary: editSummary.trim() || undefined,
    };
    manualEditsRef.current = {
      editTitle: nextTitle,
      editDeveloper: nextDev || '',
      editPublisher: nextPub || '',
      editReleaseDate: editReleaseDate.trim(),
      editRating: editRating.trim(),
      editGenres: parsedGenres.join(', '),
      editSummary: editSummary.trim(),
    };
    setSearchTitle(nextTitle);
    setEditTitle(nextTitle);
    gameRef.current = updatedGame;
    onUpdateGame(updatedGame);
    soundEngine.playSelect();
    setMetadataSaveMsg(`Saved metadata and searching stores for "${nextTitle}"${nextDev ? ` (${nextDev})` : ''}...`);
    fetchCovers(nextTitle, updatedGame);
    setTimeout(() => setMetadataSaveMsg(''), 4500);
  };

  const handleRenameAndSearch = (overrideTitle?: string) => {
    const current = getCurrentGame();
    const raw = typeof overrideTitle === 'string' ? overrideTitle : (searchTitle || editTitle);
    const cleanTitle = raw.trim();
    if (!cleanTitle || !current) return;
    setSearchTitle(cleanTitle);
    setEditTitle(cleanTitle);
    manualEditsRef.current = {
      ...manualEditsRef.current,
      editTitle: cleanTitle,
    };
    fetchGenRef.current += 1;
    setFetchedGrids([]);
    setFetchedSquareCovers([]);
    setFetchedHeroes([]);
    setFetchedLogos([]);
    const committed = commitManualEdits({ ...current, title: cleanTitle });
    if (committed) {
      onUpdateGame(committed);
      fetchCovers(cleanTitle, committed);
    }
  };

  const applyArtwork = (
    url: string,
    slotOverride?: 'covers' | 'squareCovers' | 'heroes' | 'logos',
    targetGameOverride?: Game
  ) => {
    const latest = targetGameOverride && getCurrentGame()?.id === targetGameOverride.id
      ? getCurrentGame()!
      : (targetGameOverride || getCurrentGame());
    if (!latest) return;
    const targetSlot = slotOverride || artworkSubTab;
    let updated: Game = latest;
    if (targetSlot === 'covers') {
      updated = { ...latest, coverUrl: url };
      setStatusMsg('Vertical box art saved.');
    } else if (targetSlot === 'squareCovers') {
      updated = { ...latest, squareCoverUrl: url };
      setStatusMsg('Xbox square box art saved.');
    } else if (targetSlot === 'heroes') {
      updated = { ...latest, heroUrl: url };
      setStatusMsg('Hero banner saved.');
    } else if (targetSlot === 'logos') {
      updated = { ...latest, logoUrl: url };
      setStatusMsg('Game logo saved.');
    }
    if (!gameRef.current || gameRef.current.id === updated.id) {
      gameRef.current = updated;
    }
    onUpdateGame(updated);
  };

  const handleClearArtwork = () => {
    const latest = getCurrentGame();
    if (!latest) return;
    let updated: Game = latest;
    if (artworkSubTab === 'covers') {
      updated = { ...latest, coverUrl: undefined };
      setStatusMsg('Vertical box art removed.');
    } else if (artworkSubTab === 'squareCovers') {
      updated = { ...latest, squareCoverUrl: undefined };
      setStatusMsg('Xbox square box art removed.');
    } else if (artworkSubTab === 'heroes') {
      updated = { ...latest, heroUrl: undefined };
      setStatusMsg('Hero banner removed.');
    } else if (artworkSubTab === 'logos') {
      updated = { ...latest, logoUrl: undefined };
      setStatusMsg('Game logo removed.');
    }
    gameRef.current = updated;
    onUpdateGame(updated);
    soundEngine.playSelect();
  };

  const optimizeImageToDataUrl = (
    rawFile: File,
    slot: 'covers' | 'squareCovers' | 'heroes' | 'logos'
  ): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.onload = () => {
        const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!rawDataUrl) return reject(new Error('Empty image data'));
        // Preserve animated GIFs and SVGs as-is
        if (rawFile.type === 'image/gif' || rawFile.type === 'image/svg+xml') {
          return resolve(rawDataUrl);
        }
        const img = new window.Image();
        img.onload = () => {
          try {
            const maxW = slot === 'heroes' ? 1920 : slot === 'squareCovers' ? 900 : slot === 'logos' ? 900 : 800;
            const maxH = slot === 'heroes' ? 1080 : slot === 'squareCovers' ? 900 : slot === 'logos' ? 500 : 1200;
            let w = img.naturalWidth || img.width || maxW;
            let h = img.naturalHeight || img.height || maxH;
            if (w > maxW || h > maxH) {
              const ratio = Math.min(maxW / w, maxH / h);
              w = Math.max(1, Math.round(w * ratio));
              h = Math.max(1, Math.round(h * ratio));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(rawDataUrl);
            ctx.drawImage(img, 0, 0, w, h);
            const mime = slot === 'logos' ? 'image/png' : 'image/webp';
            const quality = slot === 'logos' ? undefined : 0.9;
            const compressed = canvas.toDataURL(mime, quality);
            resolve(compressed && compressed.startsWith('data:image/') ? compressed : rawDataUrl);
          } catch {
            resolve(rawDataUrl);
          }
        };
        img.onerror = () => resolve(rawDataUrl);
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(rawFile);
    });
  };

  const processAndApplyUploadedFile = async (file: File) => {
    const targetGame = getCurrentGame();
    if (!targetGame) return;
    const targetSlot = artworkSubTab;
    setStatusMsg('Saving custom artwork...');
    try {
      const optimizedDataUrl = await optimizeImageToDataUrl(file, targetSlot);
      let finalUrl = optimizedDataUrl;
      try {
        const res = await fetch('/api/artwork/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId: targetGame.id,
            slot: targetSlot,
            dataUrl: optimizedDataUrl,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.url) {
            finalUrl = json.url;
          }
        }
      } catch {
        // Fallback to compressed dataUrl if backend endpoint is unavailable
      }
      applyArtwork(finalUrl, targetSlot, targetGame);
      soundEngine.playSelect();
    } catch (err) {
      console.error('Failed to process uploaded artwork', err);
      setStatusMsg('Failed to process image file.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processAndApplyUploadedFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      processAndApplyUploadedFile(file);
      return;
    }
    const text = e.dataTransfer.getData('text');
    if (text && (text.startsWith('http://') || text.startsWith('https://') || text.startsWith('data:image/'))) {
      applyArtwork(text.trim());
      soundEngine.playSelect();
    }
  };

  const handleApplyCustomUrl = () => {
    const cleanUrl = (customArtUrl || customCoverInput).trim();
    if (!cleanUrl) return;
    applyArtwork(cleanUrl);
    setCustomArtUrl('');
    setCustomCoverInput('');
    soundEngine.playSelect();
  };

  const handleBrowseExe = async () => {
    setIsBrowsingExe(true);
    try {
      const res = await fetch('/api/browse-file', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.path) {
          setCustomExePath(data.path);
          if (!customLaunchUri || customLaunchUri === game?.executablePath) {
            setCustomLaunchUri(data.path);
          }
        }
      }
    } catch (e) {
      console.error('Failed to browse executable', e);
    } finally {
      setIsBrowsingExe(false);
    }
  };

  const handleSaveLaunchTarget = () => {
    const current = getCurrentGame();
    if (!current) return;
    const cleanExe = customExePath.trim() || undefined;
    const cleanUri = customLaunchUri.trim() || cleanExe || current.launchUri;
    const updated: Game = {
      ...current,
      executablePath: cleanExe,
      launchUri: cleanUri,
    };
    gameRef.current = updated;
    onUpdateGame(updated);
    setSaveSuccessMsg(true);
    soundEngine.playSelect();
    setTimeout(() => setSaveSuccessMsg(false), 3000);
  };

  if (!isOpen || !game) return null;

  const hours = Math.floor((game.playTimeMinutes || 0) / 60);
  const minutes = (game.playTimeMinutes || 0) % 60;
  const timeFormatted = (game.playTimeMinutes || 0) > 0
    ? (hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`)
    : 'Unplayed';

  const sourceLabels: Record<string, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    xbox: 'Game Pass',
    gog: 'GOG Galaxy',
    emulator: game.emulatorName || 'Emulation',
    sideload: 'Local Executable',
  };

  const summaryText = game.summary?.trim()
    || (game.developer && game.developer !== 'Unknown' ? `Developed by ${game.developer}.` : null)
    || (game.executablePath ? `Installed locally at ${game.executablePath}` : 'Installed and ready to launch.');

  const artworkSlotLabel =
    artworkSubTab === 'covers' ? 'Vertical box art (2:3 · Steam)' :
    artworkSubTab === 'squareCovers' ? 'Xbox square box art (1:1)' :
    artworkSubTab === 'heroes' ? 'Hero banner (16:9)' :
    'Game logo (PNG)';

  const currentArtworkForSlot =
    artworkSubTab === 'covers' ? game.coverUrl :
    artworkSubTab === 'squareCovers' ? game.squareCoverUrl :
    artworkSubTab === 'heroes' ? game.heroUrl :
    game.logoUrl;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#08090c] text-white select-none overflow-hidden animate-launch-fade">
      {/* Subtle Ambient Grid & Cinematic Hero Stage Bleed */}
      <div className="bg-grid fixed inset-0 pointer-events-none" />
      {game && (game.heroUrl || game.coverUrl) && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
          {/* Crisp Top Hero Stage Banner */}
          <div
            className="absolute inset-x-0 top-0 h-[58%] bg-cover bg-center opacity-45 transition-all duration-700"
            style={{ backgroundImage: `url("${game.heroUrl || game.coverUrl}")` }}
          />
          {/* Ambient Soft Color Wash */}
          <div
            className="absolute inset-0 bg-cover bg-center opacity-20 filter blur-3xl scale-110"
            style={{ backgroundImage: `url("${game.heroUrl || game.coverUrl}")` }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08090c] via-[#08090c]/80 to-[#08090c]/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08090c]/90 via-[#08090c]/55 to-[#08090c]/85" />
        </div>
      )}

      {/* Floating Console Top HUD: Strictly Centered Overview/Tabs Dock with Aligned Back (Left) & Close (Right) Pills */}
      <div className="pt-2.5 px-4 md:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 shrink-0 z-30">
        {/* Top-Left: Back Pill */}
        <div className="justify-self-start">
          <button
            type="button"
            onClick={() => {
              soundEngine.playBack();
              onClose();
            }}
            className="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-xl bg-[#0c0e14]/90 hover:bg-[#141824] backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] text-xs font-medium text-white/85 hover:text-white active:scale-95 transition-all cursor-pointer"
            title="Back to Library (B button)"
          >
            <ControllerBadge button="B" size="sm" />
            <span>Back</span>
          </button>
        </div>

        {/* Top-Center: Dead-Center Floating Tab Navigation Dock */}
        <div className="justify-self-center inline-flex h-8 items-center gap-1.5 px-2.5 rounded-2xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] min-w-0 max-w-full overflow-hidden">
          <ControllerBadge button="LB" size="sm" className="hidden sm:inline-flex shrink-0 opacity-70" />

          <nav className="flex items-center gap-0.5 overflow-x-auto py-0.5" style={{ scrollbarWidth: 'none' }}>
            {([
              { id: 'overview', label: 'Overview', icon: Layers },
              { id: 'covers', label: 'Artwork & Covers', icon: Image },
              { id: 'metadata', label: 'Metadata', icon: FileText },
              { id: 'launch', label: 'Launch Target', icon: Terminal },
            ] as const).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playNavMove();
                    setActiveTab(tab.id);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl text-[11.5px] whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                    isActive
                      ? 'text-white font-semibold bg-white/[0.1] border border-white/[0.14] shadow-sm'
                      : 'text-white/50 font-medium hover:text-white/85 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  {isActive ? (
                    <span className="w-1.5 h-3 rounded-full bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.85)] shrink-0" />
                  ) : (
                    <Icon className="w-3 h-3 opacity-70" />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <ControllerBadge button="RB" size="sm" className="hidden sm:inline-flex shrink-0 opacity-70" />
        </div>

        {/* Top-Right: Matching Floating Close Pill */}
        <div className="justify-self-end">
          <button
            type="button"
            onClick={() => {
              soundEngine.playBack();
              onClose();
            }}
            className="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-xl bg-[#0c0e14]/90 hover:bg-[#141824] backdrop-blur-xl border border-white/[0.1] hover:border-rose-500/40 text-xs font-medium text-white/80 hover:text-white shadow-[0_8px_24px_rgba(0,0,0,0.85)] active:scale-95 transition-all cursor-pointer"
            title="Close Details (Esc / B)"
          >
            <X className="w-3.5 h-3.5 text-rose-400" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <main
        ref={modalBodyRef}
        className="flex-1 px-4 md:px-8 pt-8 sm:pt-10 md:pt-12 pb-4 overflow-y-auto overflow-x-hidden scroll-smooth flex flex-col justify-start min-h-0 relative z-10"
        style={{ scrollbarWidth: 'none' }}
      >
        {activeTab === 'overview' && (
          <div className="w-full max-w-6xl mx-auto p-5 sm:p-6 md:p-7 rounded-3xl bg-[#0c0e14]/85 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex flex-col md:flex-row gap-6 md:gap-8 items-start">
            {/* Left Column: Cover Poster & Action Controls */}
            <div className="w-[180px] sm:w-[200px] md:w-[218px] shrink-0 flex flex-col gap-2.5 mx-auto md:mx-0">
              <div
                onClick={() => {
                  soundEngine.playSelect();
                  setArtworkSubTab(cardShape === 'square' ? 'squareCovers' : 'covers');
                  setActiveTab('covers');
                }}
                title="Click to customize cover art"
                className={`w-full ${cardShape === 'square' ? 'aspect-square' : 'aspect-[2/3]'} rounded-2xl overflow-hidden border border-white/[0.12] shadow-[0_14px_34px_rgba(0,0,0,0.85)] bg-[#08090c] relative group cursor-pointer`}
              >
                {(cardShape === 'square' ? (game.squareCoverUrl || game.coverUrl) : game.coverUrl) ? (
                  <img
                    key={cardShape === 'square' ? (game.squareCoverUrl || game.coverUrl) : game.coverUrl}
                    src={cardShape === 'square' ? (game.squareCoverUrl || game.coverUrl) : game.coverUrl}
                    alt={game.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/40 text-xs p-4 text-center">
                    No cover art
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="text-[10.5px] font-medium text-white/90 flex items-center gap-1">
                    <Image className="w-3 h-3 text-rose-400" />
                    Customize Art
                  </span>
                </div>
              </div>

              {/* Primary Play Action Button */}
              <button
                onClick={() => {
                  soundEngine.playSelect();
                  onLaunch(game);
                }}
                className={`console-btn-primary w-full py-2.5 px-4 text-[13px] flex items-center justify-center gap-2 rounded-xl transition-all cursor-pointer ${
                  overviewFocusIdx === 0
                    ? 'ring-2 ring-white shadow-2xl scale-[1.02]'
                    : 'hover:scale-[1.01] active:scale-95'
                }`}
              >
                <ControllerBadge button="A" size="sm" />
                <Play className="w-3.5 h-3.5 fill-current" />
                <span className="font-semibold">Play game</span>
              </button>

              {/* Secondary Controls Bar */}
              <div className="grid grid-cols-4 gap-1.5 w-full">
                <button
                  onClick={() => onToggleFavorite(game.id)}
                  className={`h-9 rounded-xl flex items-center justify-center border transition-all cursor-pointer ${
                    overviewFocusIdx === 1 ? 'ring-2 ring-white' : ''
                  } ${
                    game.isFavorite
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                      : 'bg-white/[0.04] border-white/[0.08] text-white/65 hover:text-white hover:bg-white/[0.08]'
                  }`}
                  title="Favorite (Y)"
                >
                  <Heart className={`w-3.5 h-3.5 ${game.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                </button>

                <button
                  onClick={() => setActiveTab('covers')}
                  className={`h-9 rounded-xl flex items-center justify-center bg-white/[0.04] border border-white/[0.08] text-white/70 hover:text-white hover:bg-white/[0.08] transition-all cursor-pointer ${
                    overviewFocusIdx === 2 ? 'ring-2 ring-white' : ''
                  }`}
                  title="Change Artwork & Covers"
                >
                  <Image className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={() => {
                    soundEngine.playSelect();
                    fetchCovers(game.title, game);
                  }}
                  disabled={isLoadingCovers}
                  className={`h-9 rounded-xl flex items-center justify-center bg-white/[0.04] border border-white/[0.08] text-white/70 hover:text-white hover:bg-white/[0.08] transition-all cursor-pointer ${
                    overviewFocusIdx === 3 ? 'ring-2 ring-white' : ''
                  }`}
                  title="Sync metadata & artwork (X)"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCovers ? 'animate-spin text-amber-400' : ''}`} />
                </button>

                <button
                  onClick={() => requestHideConfirm(game)}
                  className={`h-9 rounded-xl flex items-center justify-center border border-rose-500/25 bg-rose-500/[0.06] text-rose-400 hover:bg-rose-500/15 transition-all cursor-pointer ${
                    overviewFocusIdx === 4 ? 'ring-2 ring-rose-500' : ''
                  }`}
                  title={game.source === 'sideload' || game.id.startsWith('manual_') ? 'Remove from library' : 'Hide from library'}
                >
                  {game.source === 'sideload' || game.id.startsWith('manual_') ? (
                    <Trash2 className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Compact Dual Artwork Slot Pill */}
              <div className="flex items-center justify-between text-[10.5px] px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/[0.06] text-white/50">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setArtworkSubTab('covers');
                    setActiveTab('covers');
                  }}
                  className="flex items-center gap-1 font-mono hover:text-white transition-colors cursor-pointer"
                  title="Edit Vertical (2:3) Cover"
                >
                  <span>2:3:</span>
                  <span className={game.coverUrl ? 'text-emerald-400 font-semibold' : 'text-white/30'}>
                    {game.coverUrl ? 'Set' : 'None'}
                  </span>
                </button>
                <div className="w-[1px] h-3 bg-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setArtworkSubTab('squareCovers');
                    setActiveTab('covers');
                  }}
                  className="flex items-center gap-1 font-mono hover:text-white transition-colors cursor-pointer"
                  title="Edit Xbox Square (1:1) Cover"
                >
                  <span>1:1:</span>
                  <span className={game.squareCoverUrl ? 'text-emerald-400 font-semibold' : 'text-white/30'}>
                    {game.squareCoverUrl ? 'Set' : 'None'}
                  </span>
                </button>
              </div>

              {statusMsg && (
                <div className="w-full text-[11px] text-white/75 bg-white/[0.04] border border-white/[0.08] rounded-xl px-2.5 py-1.5 flex items-center gap-2">
                  {isLoadingCovers ? (
                    <RefreshCw className="w-3 h-3 text-amber-400 animate-spin shrink-0" />
                  ) : (
                    <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate">{statusMsg}</span>
                </div>
              )}
            </div>

            {/* Right Column: Game Details & Attribution */}
            <div className="flex-1 min-w-0 flex flex-col justify-between gap-4 self-stretch">
              <div className="space-y-3">
                {/* Game Logo or Title */}
                <div className="flex items-center min-h-[40px]">
                  {game.logoUrl ? (
                    <img
                      key={game.logoUrl}
                      src={game.logoUrl}
                      alt={game.title}
                      className="max-h-12 md:max-h-14 max-w-[280px] sm:max-w-md object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)]"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-white leading-tight">
                      {game.title}
                    </h1>
                  )}
                </div>

                {/* Metadata Badges */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/75">
                  <span className="px-2.5 py-1 rounded-xl bg-white/[0.08] border border-white/[0.1] text-white font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-3 rounded-full bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.85)]" />
                    {sourceLabels[game.source] || game.source}
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-black/45 border border-white/[0.08] font-mono flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-white/50" />
                    {timeFormatted}
                  </span>
                  {game.rating ? (
                    <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 font-mono">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      <span className="font-semibold">{game.rating}%</span>
                      {game.ratingDesc && <span className="text-white/55 text-[11px] font-sans ml-0.5">({game.ratingDesc})</span>}
                    </div>
                  ) : null}
                </div>

                {/* Synopsis */}
                <p className="text-xs sm:text-[13.5px] text-white/80 leading-relaxed max-w-3xl pt-0.5">
                  {summaryText}
                </p>
              </div>

              {/* HowLongToBeat Module — Unified Obsidian Glass Palette */}
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3 shadow-inner">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-white font-semibold tracking-tight min-w-0">
                    <span className="w-1.5 h-3.5 rounded-full bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.85)] shrink-0" />
                    <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>HowLongToBeat</span>
                    {game.hltb?.gameName && (
                      <span className="text-[11px] text-white/45 font-normal truncate max-w-[220px]">
                        · {game.hltb.gameName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => {
                        const nextState = !showHltbSearch;
                        setShowHltbSearch(nextState);
                        if (nextState && hltbCandidates.length === 0) {
                          handleSearchHltb(hltbSearchQuery || game.title);
                        }
                      }}
                      className="px-2.5 py-1 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/85 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
                      title="Search HowLongToBeat for custom title"
                    >
                      <Search className="w-3 h-3 text-rose-400" />
                      <span>{showHltbSearch ? 'Hide search' : (game.hltb ? 'Change / Search' : 'Search HLTB')}</span>
                    </button>

                    {game.hltb && (
                      <button
                        onClick={handleClearHltb}
                        className="h-6 w-6 rounded-xl bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/30 text-white/50 hover:text-rose-300 flex items-center justify-center transition-all cursor-pointer"
                        title="Remove HowLongToBeat pairing"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Search Drawer */}
                {showHltbSearch && (
                  <div className="pt-2 pb-1 space-y-2 border-t border-white/[0.08]">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={hltbSearchQuery}
                          onChange={(e) => setHltbSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSearchHltb();
                          }}
                          placeholder="Game title, HLTB URL, or ID (e.g. 70093)..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-black/60 border border-white/10 text-xs text-white placeholder-white/35 focus:outline-none focus:border-rose-500/50"
                        />
                      </div>
                      <button
                        onClick={() => handleSearchHltb()}
                        disabled={isSearchingHltb}
                        className="px-3.5 py-1.5 rounded-xl console-btn-primary disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                      >
                        {isSearchingHltb ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <Search className="w-3 h-3" />
                        )}
                        <span>Search</span>
                      </button>
                    </div>

                    {/* Candidate Results */}
                    {hltbCandidates.length > 0 && (
                      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1" style={{ scrollbarWidth: 'thin' }}>
                        {hltbCandidates.map((cand) => {
                          const isCurrentMatch = game.hltb?.hltbId === cand.hltbId;
                          return (
                            <div
                              key={cand.hltbId || cand.gameName}
                              className={`p-2 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                                isCurrentMatch
                                  ? 'bg-rose-500/15 border-rose-500/40 text-white'
                                  : 'bg-black/45 border-white/[0.07] text-white/80 hover:bg-white/[0.04]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold truncate text-white">
                                  {cand.gameName}
                                </div>
                                <div className="flex items-center gap-2 font-mono text-[11px] text-white/60 mt-0.5">
                                  <span>Main: <strong className="text-white">{cand.main}h</strong></span>
                                  <span>·</span>
                                  <span>Extra: <strong className="text-sky-300">{cand.extra}h</strong></span>
                                  <span>·</span>
                                  <span>100%: <strong className="text-amber-300">{cand.completionist}h</strong></span>
                                </div>
                              </div>

                              <button
                                onClick={() => handleSelectHltb(cand)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer shrink-0 flex items-center gap-1 ${
                                  isCurrentMatch
                                    ? 'bg-rose-600 text-white shadow-sm'
                                    : 'bg-white/[0.08] hover:bg-rose-600 text-white/90 hover:text-white'
                                }`}
                              >
                                {isCurrentMatch ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Active</span>
                                  </>
                                ) : (
                                  <span>Apply</span>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {hltbStatusMsg && (
                  <div className="text-[11.5px] text-emerald-200/90 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-2.5 py-1.5 flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{hltbStatusMsg}</span>
                  </div>
                )}

                {/* 3-Column Completion Pills */}
                {game.hltb && (game.hltb.main > 0 || game.hltb.extra > 0 || game.hltb.completionist > 0) ? (
                  <div className="grid grid-cols-3 gap-2.5 text-center font-mono pt-0.5">
                    <div className="p-2.5 rounded-xl bg-black/50 border border-white/[0.07] border-t-2 border-t-rose-500/70">
                      <span className="text-[11px] text-white/55 block font-sans font-medium">Main Story</span>
                      <span className="text-sm sm:text-base font-bold text-white block mt-0.5">
                        {game.hltb.main > 0 ? `${game.hltb.main} Hours` : '--'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/50 border border-white/[0.07] border-t-2 border-t-sky-500/70">
                      <span className="text-[11px] text-sky-300/75 block font-sans font-medium">Main + Extra</span>
                      <span className="text-sm sm:text-base font-bold text-sky-300 block mt-0.5">
                        {game.hltb.extra > 0 ? `${game.hltb.extra} Hours` : '--'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/50 border border-white/[0.07] border-t-2 border-t-amber-500/70">
                      <span className="text-[11px] text-amber-300/75 block font-sans font-medium">100% Complete</span>
                      <span className="text-sm sm:text-base font-bold text-amber-300 block mt-0.5">
                        {game.hltb.completionist > 0 ? `${game.hltb.completionist} Hours` : '--'}
                      </span>
                    </div>
                  </div>
                ) : !showHltbSearch ? (
                  <div className="text-center py-1.5 text-white/45 text-xs">
                    No completion times linked.{' '}
                    <button
                      onClick={() => {
                        setShowHltbSearch(true);
                        handleSearchHltb(game.title);
                      }}
                      className="text-rose-400 hover:text-rose-300 underline font-medium cursor-pointer"
                    >
                      Search HowLongToBeat
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Unified Technical Spec Strip & Quick Action Rows */}
              <div className="space-y-2.5">
                <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] overflow-hidden text-xs">
                  <div className="p-3">
                    <span className="text-[10.5px] uppercase tracking-wider text-white/40 block">Developer</span>
                    <span className="text-white/95 font-medium text-xs mt-0.5 block truncate" title={game.developer}>
                      {game.developer || (isLoadingCovers ? 'Fetching...' : 'Not specified')}
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-[10.5px] uppercase tracking-wider text-white/40 block">Publisher</span>
                    <span className="text-white/95 font-medium text-xs mt-0.5 block truncate" title={game.publisher || game.developer}>
                      {game.publisher || game.developer || (isLoadingCovers ? 'Fetching...' : 'Not specified')}
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-[10.5px] uppercase tracking-wider text-white/40 block">Release Date</span>
                    <span className="text-white/95 font-mono font-medium text-xs mt-0.5 block">
                      {game.releaseDate || (isLoadingCovers ? 'Fetching...' : 'Not specified')}
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-[10.5px] uppercase tracking-wider text-white/40 block">Genres</span>
                    <span className="text-white/95 font-medium text-xs mt-0.5 block truncate" title={game.genres?.join(', ')}>
                      {game.genres && game.genres.length > 0 ? game.genres.join(', ') : 'Game'}
                    </span>
                  </div>
                </div>

                {/* Quick Links */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div
                    onClick={() => setActiveTab('launch')}
                    className="px-3.5 py-2.5 rounded-2xl bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.07] hover:border-white/[0.14] flex items-center justify-between gap-3 text-xs transition-all cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="text-white/40 text-[10.5px] uppercase tracking-wider block">Launch target</span>
                      <span className="truncate text-white/80 font-mono text-[11px] block mt-0.5" title={game.executablePath || game.launchUri}>
                        {game.executablePath || game.launchUri || 'System protocol'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTab('launch');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] text-xs font-medium text-white/90 transition-colors shrink-0 cursor-pointer"
                    >
                      Configure
                    </button>
                  </div>

                  <div
                    onClick={() => setActiveTab('metadata')}
                    className="px-3.5 py-2.5 rounded-2xl bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.07] hover:border-white/[0.14] flex items-center justify-between gap-3 text-xs transition-all cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="text-white/40 text-[10.5px] uppercase tracking-wider block">Store metadata</span>
                      <span className="truncate text-white/80 text-[11px] block mt-0.5">
                        {metadataCandidates.length > 0
                          ? `${metadataCandidates.length} store profile${metadataCandidates.length > 1 ? 's' : ''} matched`
                          : 'Edit details or match store profile'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTab('metadata');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] text-xs font-medium text-white/90 transition-colors shrink-0 cursor-pointer"
                    >
                      Edit metadata
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'covers' && (
          <div className="w-full max-w-6xl mx-auto p-5 sm:p-6 md:p-7 rounded-3xl bg-[#0c0e14]/85 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.85)] space-y-4">
            {/* Controls Header */}
            <div className="pb-3 border-b border-white/[0.08] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={searchTitle}
                    onChange={(e) => {
                      setSearchTitle(e.target.value);
                      setEditTitle(e.target.value);
                    }}
                    placeholder="Enter game title to search artwork (e.g. Banishers: Ghosts of New Eden)..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.1] text-white placeholder-white/35 text-xs font-medium focus:outline-none focus:border-white/35 select-text"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleRenameAndSearch();
                    }}
                  />
                  <button
                    onClick={() => handleRenameAndSearch()}
                    disabled={isLoadingCovers}
                    className="console-btn-primary py-2 px-3.5 text-xs shrink-0 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCovers ? 'animate-spin' : ''}`} />
                    <span>Search artwork</span>
                  </button>
                  <button
                    onClick={() => setShowCustomUrlInput(!showCustomUrlInput)}
                    className={`h-[34px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                      showCustomUrlInput || customCoverInput
                        ? 'bg-white/15 border-white/30 text-white'
                        : 'bg-white/[0.04] border-white/10 text-white/70 hover:text-white hover:bg-white/10'
                    }`}
                    title="Use direct image URL or local file path"
                  >
                    <LinkIcon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Custom URL</span>
                  </button>
                </div>
              </div>

              {/* Artwork Type Sub-Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <div className="hidden sm:flex items-center gap-1 text-white/40 mr-1" title="Previous Type (LT)">
                    <ControllerBadge button="LT" size="sm" />
                  </div>

                  <button
                    onClick={() => {
                      setArtworkSubTab('covers');
                      setCoverFocusArea('grid');
                      setFocusedCoverIndex(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                      artworkSubTab === 'covers'
                        ? 'text-white bg-white/[0.1] font-semibold'
                        : 'text-white/50 hover:text-white/80 hover:bg-white/[0.04]'
                    } ${
                      coverFocusArea === 'tabs' && artworkSubTab === 'covers'
                        ? 'ring-2 ring-white'
                        : ''
                    }`}
                  >
                    <Image className="w-3.5 h-3.5" />
                    <span>Vertical (2:3 · {fetchedGrids.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setArtworkSubTab('squareCovers');
                      setCoverFocusArea('grid');
                      setFocusedCoverIndex(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                      artworkSubTab === 'squareCovers'
                        ? 'text-white bg-white/[0.1] font-semibold'
                        : 'text-white/50 hover:text-white/80 hover:bg-white/[0.04]'
                    } ${
                      coverFocusArea === 'tabs' && artworkSubTab === 'squareCovers'
                        ? 'ring-2 ring-white'
                        : ''
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Xbox Square (1:1 · {fetchedSquareCovers.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setArtworkSubTab('heroes');
                      setCoverFocusArea('grid');
                      setFocusedCoverIndex(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                      artworkSubTab === 'heroes'
                        ? 'text-white bg-white/[0.1] font-semibold'
                        : 'text-white/50 hover:text-white/80 hover:bg-white/[0.04]'
                    } ${
                      coverFocusArea === 'tabs' && artworkSubTab === 'heroes'
                        ? 'ring-2 ring-white'
                        : ''
                    }`}
                  >
                    <span>Hero banners ({fetchedHeroes.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setArtworkSubTab('logos');
                      setCoverFocusArea('grid');
                      setFocusedCoverIndex(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                      artworkSubTab === 'logos'
                        ? 'text-white bg-white/[0.1] font-semibold'
                        : 'text-white/50 hover:text-white/80 hover:bg-white/[0.04]'
                    } ${
                      coverFocusArea === 'tabs' && artworkSubTab === 'logos'
                        ? 'ring-2 ring-white'
                        : ''
                    }`}
                  >
                    <span>Logos ({fetchedLogos.length})</span>
                  </button>

                  <div className="hidden sm:flex items-center gap-1 text-white/40 ml-1" title="Next Type (RT)">
                    <ControllerBadge button="RT" size="sm" />
                  </div>
                </div>

                <p className="text-[11px] text-white/50 truncate max-w-[280px] text-right">
                  {statusMsg}
                </p>
              </div>

              {/* Custom Artwork Upload & Drop Zone Bar */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={handleDrop}
                className={`p-3 rounded-2xl border transition-all ${
                  isDraggingOver
                    ? 'bg-rose-500/10 border-rose-500 ring-2 ring-rose-500/50 scale-[1.005]'
                    : 'bg-white/[0.02] border-white/[0.07]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Slot preview thumbnail */}
                    <div className="w-10 h-10 rounded-lg bg-black/50 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                      {currentArtworkForSlot ? (
                        <img
                          src={currentArtworkForSlot}
                          alt="Current slot artwork"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Upload className="w-4 h-4 text-white/30" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {artworkSlotLabel}
                        </span>
                        {currentArtworkForSlot ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 font-mono shrink-0">
                            Saved
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.06] text-white/40 font-mono shrink-0">
                            Default / None
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-white/45 truncate mt-0.5">
                        Upload file from disk, drag & drop an image, or paste an image URL below.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const cur = getCurrentGame();
                          const res = await fetch('/api/browse-image', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              gameId: cur?.id || 'game',
                              slot: artworkSubTab,
                            }),
                          });
                          if (res.ok) {
                            const data = await res.json();
                            if (data.success && data.url) {
                              applyArtwork(data.url);
                              soundEngine.playSelect();
                              return;
                            }
                            if (data.success && data.url === null) {
                              return; // User cancelled native dialog
                            }
                          }
                        } catch {}
                        fileInputRef.current?.click();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] active:scale-95 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload file</span>
                    </button>

                    {currentArtworkForSlot && (
                      <button
                        onClick={handleClearArtwork}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium flex items-center gap-1 cursor-pointer transition-all"
                        title="Clear artwork for this slot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Clear</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Direct URL input row */}
                <div className="mt-2.5 pt-2.5 border-t border-white/[0.05] flex items-center gap-2">
                  <input
                    type="text"
                    value={customArtUrl}
                    onChange={(e) => setCustomArtUrl(e.target.value)}
                    placeholder={`Paste direct image URL for ${artworkSlotLabel}...`}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyCustomUrl();
                    }}
                  />
                  <button
                    onClick={handleApplyCustomUrl}
                    disabled={!customArtUrl.trim()}
                    className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 active:scale-95 text-white text-xs font-medium disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shrink-0"
                  >
                    Apply URL
                  </button>
                </div>
              </div>
            </div>

            {/* Vertical Covers Grid */}
            {artworkSubTab === 'covers' && (
              fetchedGrids.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {fetchedGrids.map((grid, index) => {
                    const isSelected = game.coverUrl === grid.url;
                    const isFocused = coverFocusArea === 'grid' && index === focusedCoverIndex;
                    return (
                      <div
                        key={grid.id}
                        ref={isFocused ? focusedCoverElRef : undefined}
                        onClick={() => {
                          setCoverFocusArea('grid');
                          setFocusedCoverIndex(index);
                          applyArtwork(grid.url);
                        }}
                        className={`relative aspect-[2/3] rounded-xl overflow-hidden border cursor-pointer group transition-all bg-[#0d1017] ${
                          isFocused
                            ? 'border-white ring-2 ring-white scale-[1.02] shadow-xl z-10'
                            : isSelected
                            ? 'border-rose-500 ring-2 ring-rose-500'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <img
                          src={grid.thumb || grid.url}
                          alt="Cover candidate"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          onError={() => {
                            setFetchedGrids((prev) => prev.filter((item) => item.id !== grid.id));
                          }}
                        />
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-lg bg-rose-600 flex items-center justify-center text-white shadow-md">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-white/45 text-xs bg-white/[0.02] rounded-2xl border border-white/[0.06]">
                  {isLoadingCovers ? 'Searching store and community artwork...' : 'No box art found. Enter a game title above and click "Search artwork".'}
                </div>
              )
            )}

            {/* Xbox Square Covers Grid */}
            {artworkSubTab === 'squareCovers' && (
              fetchedSquareCovers.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {fetchedSquareCovers.map((sq, index) => {
                    const isSelected = game.squareCoverUrl === sq.url;
                    const isFocused = coverFocusArea === 'grid' && index === focusedCoverIndex;
                    return (
                      <div
                        key={sq.id}
                        ref={isFocused ? focusedCoverElRef : undefined}
                        onClick={() => {
                          setCoverFocusArea('grid');
                          setFocusedCoverIndex(index);
                          applyArtwork(sq.url);
                        }}
                        className={`relative aspect-square rounded-xl overflow-hidden border cursor-pointer group transition-all bg-[#0d1017] ${
                          isFocused
                            ? 'border-white ring-2 ring-white scale-[1.02] shadow-xl z-10'
                            : isSelected
                            ? 'border-rose-500 ring-2 ring-rose-500'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <img
                          src={sq.thumb || sq.url}
                          alt="Xbox square cover candidate"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          onError={() => {
                            setFetchedSquareCovers((prev) => prev.filter((item) => item.id !== sq.id));
                          }}
                        />
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-lg bg-rose-600 flex items-center justify-center text-white shadow-md">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-white/45 text-xs bg-white/[0.02] rounded-2xl border border-white/[0.06]">
                  {isLoadingCovers
                    ? 'Searching square Xbox artwork...'
                    : 'No square artwork found online. Use "Upload file" or paste a direct image URL above.'}
                </div>
              )
            )}

            {/* Hero Banners Grid */}
            {artworkSubTab === 'heroes' && (
              fetchedHeroes.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {fetchedHeroes.map((hero, index) => {
                    const isSelected = game.heroUrl === hero.url;
                    const isFocused = coverFocusArea === 'grid' && index === focusedCoverIndex;
                    return (
                      <div
                        key={hero.id}
                        ref={isFocused ? focusedCoverElRef : undefined}
                        onClick={() => {
                          setCoverFocusArea('grid');
                          setFocusedCoverIndex(index);
                          applyArtwork(hero.url);
                        }}
                        className={`relative aspect-[16/9] rounded-xl overflow-hidden border cursor-pointer group transition-all bg-[#0d1017] ${
                          isFocused
                            ? 'border-white ring-2 ring-white scale-[1.02] shadow-xl z-10'
                            : isSelected
                            ? 'border-rose-500 ring-2 ring-rose-500'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <img
                          src={hero.thumb || hero.url}
                          alt="Hero banner candidate"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          onError={() => {
                            setFetchedHeroes((prev) => prev.filter((item) => item.id !== hero.id));
                          }}
                        />
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-lg bg-rose-600 flex items-center justify-center text-white shadow-md">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-white/45 text-xs bg-white/[0.02] rounded-2xl border border-white/[0.06]">
                  {isLoadingCovers ? 'Searching hero banners...' : 'No hero banners found. Enter the title above and click "Search artwork".'}
                </div>
              )
            )}

            {/* Logos Grid */}
            {artworkSubTab === 'logos' && (
              fetchedLogos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  {fetchedLogos.map((logo, index) => {
                    const isSelected = game.logoUrl === logo.url;
                    const isFocused = coverFocusArea === 'grid' && index === focusedCoverIndex;
                    return (
                      <div
                        key={logo.id}
                        ref={isFocused ? focusedCoverElRef : undefined}
                        onClick={() => {
                          setCoverFocusArea('grid');
                          setFocusedCoverIndex(index);
                          applyArtwork(logo.url);
                        }}
                        className={`relative aspect-[3/1] bg-[#0d1017] rounded-xl p-3 flex items-center justify-center border cursor-pointer group transition-all ${
                          isFocused
                            ? 'border-white ring-2 ring-white scale-[1.02] shadow-xl z-10'
                            : isSelected
                            ? 'border-rose-500 ring-2 ring-rose-500'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <img
                          src={logo.thumb || logo.url}
                          alt="Logo candidate"
                          className="max-h-full max-w-full object-contain filter drop-shadow-md group-hover:scale-105 transition-transform duration-300"
                          onError={() => {
                            setFetchedLogos((prev) => prev.filter((item) => item.id !== logo.id));
                          }}
                        />
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-lg bg-rose-600 flex items-center justify-center text-white shadow-md">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-12 text-center text-white/45 text-xs bg-white/[0.02] rounded-2xl border border-white/[0.06]">
                  {isLoadingCovers ? 'Searching game logos...' : 'No transparent logos found. Enter the title above and click "Search artwork".'}
                </div>
              )
            )}
          </div>
        )}

        {activeTab === 'metadata' && (
          <div className="w-full max-w-6xl mx-auto p-5 sm:p-6 md:p-7 rounded-3xl bg-[#0c0e14]/85 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.85)] space-y-6 text-xs">
            {metadataSaveMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2.5 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{metadataSaveMsg}</span>
              </div>
            )}

            {/* SECTION 1: Store Metadata Profiles */}
            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">Store metadata profiles</h3>
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[11px] text-white/75 font-medium">
                      Query: "{(editTitle || searchTitle || game.title).trim()}"
                      {editDeveloper.trim() && !isBlankMeta(editDeveloper) ? ` · ${editDeveloper.trim()}` : ''}
                      {editPublisher.trim() && !isBlankMeta(editPublisher) && editPublisher.trim().toLowerCase() !== editDeveloper.trim().toLowerCase()
                        ? ` · ${editPublisher.trim()}`
                        : ''}
                    </span>
                  </div>
                  <p className="text-xs text-white/50 mt-0.5">
                    Select a profile from Steam, GOG, Epic Games, or RAWG to populate official studio details and artwork.
                  </p>
                </div>
                <button
                  onClick={() => handleRenameAndSearch(editTitle || searchTitle || game.title)}
                  disabled={isLoadingCovers}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] active:scale-95 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all shrink-0 self-start sm:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCovers ? 'animate-spin' : ''}`} />
                  <span>{isLoadingCovers ? 'Searching stores...' : 'Re-fetch stores'}</span>
                </button>
              </div>

              {metadataCandidates.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {metadataCandidates.map((cand, idx) => {
                    const provider = cand.provider || 'Store';
                    const isSteam = provider.toLowerCase().includes('steam');
                    const isGog = provider.toLowerCase().includes('gog');
                    const isEpic = provider.toLowerCase().includes('epic');
                    const isRawg = provider.toLowerCase().includes('rawg');

                    const badgeStyle = isSteam
                      ? 'bg-[#1b2838] text-[#66c0f4] border-[#2a475e]'
                      : isGog
                      ? 'bg-[#2a174d] text-[#d69eff] border-[#5e3b9b]'
                      : isEpic
                      ? 'bg-neutral-800 text-white border-neutral-700'
                      : isRawg
                      ? 'bg-[#1e293b] text-amber-400 border-amber-600/40'
                      : 'bg-white/10 text-white border-white/20';

                    return (
                      <div
                        key={`${cand.provider}-${idx}`}
                        className="flex flex-col justify-between p-4 rounded-xl bg-black/40 border border-white/[0.08] hover:border-white/20 transition-all space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${badgeStyle}`}>
                              {provider}
                            </span>
                            {cand.rating !== undefined && (
                              <div className="flex items-center gap-1 text-amber-400 text-xs font-semibold font-mono">
                                <Star className="w-3.5 h-3.5 fill-amber-400" />
                                <span>{cand.rating}%</span>
                              </div>
                            )}
                          </div>

                          <div>
                            <div className="text-sm font-semibold text-white truncate" title={cand.title}>
                              {cand.title}
                            </div>
                            <div className="text-[11px] text-white/55 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span><span className="text-white/35">Developer:</span> {cand.developer || 'Not listed'}</span>
                              <span><span className="text-white/35">Publisher:</span> {cand.publisher || cand.developer || 'Not listed'}</span>
                            </div>
                          </div>

                          {cand.releaseDate && (
                            <div className="text-[11px] text-white/50 flex items-center gap-1 font-mono">
                              <Calendar className="w-3 h-3 text-white/35" />
                              <span>{cand.releaseDate}</span>
                            </div>
                          )}

                          {cand.genres && cand.genres.length > 0 && (
                            <div className="text-[11px] text-white/45 flex items-center gap-1 truncate" title={cand.genres.join(', ')}>
                              <Tag className="w-3 h-3 text-white/35 shrink-0" />
                              <span>{cand.genres.join(', ')}</span>
                            </div>
                          )}

                          {cand.summary && (
                            <p className="text-[11px] text-white/70 line-clamp-2 pt-1.5 border-t border-white/[0.05]">
                              {cand.summary}
                            </p>
                          )}
                        </div>

                        <button
                          onClick={() => handleApplyCandidate(cand)}
                          className="w-full mt-2 py-2 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] active:scale-[0.99] text-white text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-white/[0.08]"
                        >
                          <Check className="w-3.5 h-3.5 text-rose-400" />
                          <span>Apply {provider} profile</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 px-4 text-center rounded-xl bg-black/20 border border-white/[0.05] space-y-3">
                  <p className="text-white/45 text-xs">
                    {isLoadingCovers
                      ? 'Querying Steam, GOG, Epic Games, and RAWG...'
                      : 'No store metadata profiles loaded yet.'}
                  </p>
                  <button
                    onClick={() => handleRenameAndSearch(editTitle || searchTitle || game.title)}
                    disabled={isLoadingCovers}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition-all cursor-pointer inline-flex items-center gap-2"
                  >
                    <Search className="w-3.5 h-3.5 text-white/60" />
                    <span>Search stores for profiles</span>
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 2: Manual Metadata & Attribution Editor */}
            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-4">
              <div className="pb-3 border-b border-white/[0.06]">
                <h3 className="font-display text-sm font-semibold text-white">Manual attribution & details</h3>
                <p className="text-xs text-white/50 mt-0.5">
                  Edit game title, developer, or publisher below to refine metadata and artwork searches across all stores.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Game title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => {
                      setEditTitle(e.target.value);
                      setSearchTitle(e.target.value);
                    }}
                    placeholder="Official game title..."
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Release date</label>
                  <input
                    type="text"
                    value={editReleaseDate}
                    onChange={(e) => setEditReleaseDate(e.target.value)}
                    placeholder="YYYY-MM-DD or Year (e.g. 2024)"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Developer</label>
                  <input
                    type="text"
                    value={editDeveloper}
                    onChange={(e) => setEditDeveloper(e.target.value)}
                    placeholder="Development studio (e.g. DON'T NOD)"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-white/65 block">Publisher</label>
                    {editDeveloper.trim() && (
                      <button
                        type="button"
                        onClick={() => setEditPublisher(editDeveloper)}
                        className="text-[11px] text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
                        title="Copy developer into publisher"
                      >
                        Use developer name
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editPublisher}
                    onChange={(e) => setEditPublisher(e.target.value)}
                    placeholder="Publisher (e.g. Focus Entertainment)"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Rating (0–100)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={editRating}
                    onChange={(e) => setEditRating(e.target.value)}
                    placeholder="e.g. 88"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Genres (comma-separated)</label>
                  <input
                    type="text"
                    value={editGenres}
                    onChange={(e) => setEditGenres(e.target.value)}
                    placeholder="Action, RPG, Adventure"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 select-text"
                  />
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-medium text-white/65 block">Synopsis</label>
                  <textarea
                    rows={4}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    placeholder="Overview or game description..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-white placeholder-white/30 text-xs font-medium focus:outline-none focus:border-white/40 resize-y select-text"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-[11px] text-white/45 order-2 sm:order-1">
                  Saving applies your edits and searches stores using your title, developer, and publisher.
                </span>
                <div className="flex items-center gap-3 w-full sm:w-auto order-1 sm:order-2">
                  <button
                    onClick={() => handleRenameAndSearch(editTitle)}
                    disabled={isLoadingCovers}
                    className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/85 hover:text-white border border-white/10 text-xs font-medium transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Search className="w-3.5 h-3.5 text-white/60" />
                    <span>Search with edited details</span>
                  </button>
                  <button
                    onClick={handleSaveManualMetadata}
                    disabled={isLoadingCovers}
                    className="flex-1 sm:flex-none console-btn-primary py-2 px-5 text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save & search metadata</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'launch' && (
          <div className="w-full max-w-6xl mx-auto p-5 sm:p-6 md:p-7 rounded-3xl bg-[#0c0e14]/85 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.85)] space-y-5 text-xs">
            {saveSuccessMsg && (
              <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 flex items-center gap-3">
                <Check className="w-4 h-4 text-emerald-400" />
                <span className="font-medium">Launch target saved.</span>
              </div>
            )}

            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white/85">
                  Game executable (.exe, .lnk, .bat, .iso)
                </span>
                <span className="text-white/45">Select from disk or enter path</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customExePath}
                  onChange={(e) => setCustomExePath(e.target.value)}
                  placeholder="e.g. D:\Games\Cyberpunk 2077\bin\x64\Cyberpunk2077.exe"
                  className="flex-1 px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:outline-none focus:border-white/40 select-text"
                />
                <button
                  type="button"
                  onClick={handleBrowseExe}
                  disabled={isBrowsingExe}
                  className="console-btn-secondary py-2.5 px-4 text-xs shrink-0 flex items-center gap-2 cursor-pointer"
                  title="Browse disk for game executable"
                >
                  <Terminal className="w-3.5 h-3.5 text-white/70" />
                  <span>{isBrowsingExe ? 'Browsing...' : 'Browse file'}</span>
                </button>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white/85">
                  Launch protocol / URI arguments
                </span>
                <span className="text-white/45">Direct execution string or store URI</span>
              </div>
              <input
                type="text"
                value={customLaunchUri}
                onChange={(e) => setCustomLaunchUri(e.target.value)}
                placeholder="e.g. steam://rungameid/1091500 or D:\Games\Game.exe -fullscreen"
                className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:outline-none focus:border-white/40 select-text"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleSaveLaunchTarget}
                className="console-btn-primary py-2.5 px-6 text-xs flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save launch target</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Destructive Action Confirmation (in-app, gamepad-first) */}
      {confirmAction && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm animate-launch-fade select-none">
          <div className="w-[420px] max-w-[92%] p-6 rounded-2xl bg-[#0d1017] border border-rose-500/30 shadow-2xl animate-launch-rise space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0 text-rose-400">
                {confirmAction.mode === 'remove' ? <Trash2 className="w-[18px] h-[18px]" /> : <EyeOff className="w-[18px] h-[18px]" />}
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white tracking-tight">
                  {confirmAction.mode === 'remove' ? 'Remove game from library?' : 'Hide this game?'}
                </h3>
                <p className="text-xs text-white/60 mt-1 leading-relaxed">
                  {confirmAction.mode === 'remove' ? (
                    <>
                      <span className="text-white/85 font-medium truncate">{confirmAction.title}</span>
                      {' '}will be removed along with its playtime, favorites, and custom artwork.
                    </>
                  ) : (
                    <>
                      <span className="text-white/85 font-medium truncate">{confirmAction.title}</span>
                      {' '}stays in your library data but won't appear until you rescan.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                autoFocus
                onClick={() => {
                  soundEngine.playSelect();
                  performConfirmedHide();
                }}
                className="flex-1 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <ControllerBadge button="A" size="sm" />
                <span>{confirmAction.mode === 'remove' ? 'Remove game' : 'Hide game'}</span>
              </button>
              <button
                onClick={cancelConfirmedHide}
                className="flex-1 h-10 rounded-xl console-btn-secondary justify-center text-xs flex items-center gap-2"
              >
                <ControllerBadge button="B" size="sm" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating HUD: Left (Battery Indicator) · Right (Tiny Prompt Pill) */}
      <div className="pb-2.5 pt-0.5 px-4 md:px-6 flex items-center justify-between shrink-0 z-30 pointer-events-none">
        {/* Bottom-Left: Live Battery & Clock Indicator Pill */}
        <div className="pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] text-[11px]">
          {(() => {
            const maxTemp = Math.max(hardware?.cpuTempC || 0, hardware?.gpuTempC || 0);
            if (maxTemp >= 80) {
              return (
                <>
                  <div
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300"
                    title={`System temperature: ${maxTemp}°C`}
                  >
                    <Flame className="w-3 h-3 text-rose-400" />
                    <span className="text-[10.5px] font-mono font-semibold">{maxTemp}°C</span>
                  </div>
                  <div className="w-[1px] h-3 bg-white/[0.1]" />
                </>
              );
            }
            return null;
          })()}

          {hardware?.hasBattery !== false && (
            <div className="flex items-center gap-1.5">
              {hardware?.isCharging ? (
                <div className="flex items-center gap-1" title="Battery charging">
                  <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-mono font-semibold">{hardware?.batteryPercent ?? 100}%</span>
                </div>
              ) : (hardware?.batteryPercent ?? 100) <= 20 ? (
                <div
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                    (hardware?.batteryPercent ?? 100) <= 10
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                  title="Low battery"
                >
                  <BatteryWarning className="w-3.5 h-3.5" />
                  <span className="font-mono font-semibold text-[10.5px]">{hardware?.batteryPercent ?? 100}%</span>
                </div>
              ) : (
                <div className="flex items-center gap-1" title={`Battery: ${hardware?.batteryPercent ?? 100}%`}>
                  <Battery className="w-3.5 h-3.5 text-emerald-400/85" />
                  <span className="text-white/90 font-mono font-medium">{hardware?.batteryPercent ?? 100}%</span>
                </div>
              )}

              {hardware?.supportsTdp !== false && hardware?.isHandheld && (
                <span className="text-white/60 hidden lg:inline font-mono text-[10.5px] border-l border-white/10 pl-1.5">
                  {hardware?.tdpWatts}W
                </span>
              )}
            </div>
          )}

          {timeStr && (
            <>
              <div className="w-[1px] h-3 bg-white/[0.1] hidden sm:block" />
              <span className="text-[11px] font-medium text-white/70 font-mono hidden sm:inline">
                {timeStr}
              </span>
            </>
          )}
        </div>

        {/* Bottom-Right: Compact Mini Controller Prompt Pill */}
        <div className="pointer-events-auto inline-flex items-center gap-2 px-2 py-0.5 rounded-xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] text-[10px] text-white/65 select-none">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'launch') {
                handleSaveLaunchTarget();
              } else if (activeTab === 'overview') {
                soundEngine.playSelect();
                onLaunch(game);
              }
            }}
            className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
          >
            <ControllerBadge button="A" size="sm" />
            <span className="font-medium text-white/85">
              {activeTab === 'covers' ? 'Apply' : activeTab === 'launch' ? 'Save' : 'Play'}
            </span>
          </button>

          {activeTab === 'overview' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playSelect();
                fetchCovers(game.title, game);
              }}
              className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
            >
              <ControllerBadge button="X" size="sm" />
              <span>Sync</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              soundEngine.playBack();
              onClose();
            }}
            className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
          >
            <ControllerBadge button="B" size="sm" />
            <span>Back</span>
          </button>
        </div>
      </div>
    </div>
  );
};
