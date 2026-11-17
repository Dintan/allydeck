import React, { useState, useEffect } from 'react';
import { AppSettings, HardwareState } from '../types';
import { 
  X, RefreshCw, Terminal, Key, Shield, Download, Check,
  HardDrive, FolderPlus, Trash2, Layers, Sliders, LayoutGrid
} from 'lucide-react';
import { SystemDrive } from '../server/nativeScanners';

import { FolderPickerModal } from './FolderPickerModal';
import { ControllerBadge } from './ControllerBadge';
import { isAppInputActive } from '../hooks/inputGate';
import { soundEngine } from '../services/sound/soundEngine';
import { libraryManager } from '../services/scanners/libraryManager';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (newSettings: AppSettings) => void;
  onRescanLibrary: () => void;
  onAddManualGame?: () => void;
  isScanning: boolean;
  scanStatus?: string;
  hardware?: HardwareState;
  onSetFseMode?: (enable: boolean) => Promise<void>;
  onRegisterFseHome?: (action: 'register' | 'unregister') => Promise<{ success: boolean; error?: string }>;
  onSystemPower?: (action: 'sleep' | 'restart' | 'shutdown') => void;
  onSaveUbisoftPassword?: (password: string) => Promise<boolean>;
}

type SettingsTab = 'layout' | 'drives' | 'stores' | 'fse' | 'metadata' | 'general';

const TABS_CONFIG: { id: SettingsTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'layout', label: 'Display', icon: LayoutGrid },
  { id: 'drives', label: 'Storage', icon: HardDrive },
  { id: 'stores', label: 'Stores', icon: Layers },
  { id: 'fse', label: 'System', icon: Terminal },
  { id: 'metadata', label: 'Metadata', icon: Key },
  { id: 'general', label: 'Audio', icon: Sliders },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onRescanLibrary,
  onAddManualGame,
  isScanning,
  scanStatus,
  hardware,
  onSetFseMode,
  onRegisterFseHome,
  onSystemPower,
  onSaveUbisoftPassword,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('layout');
  const [steamGridDbKey, setSteamGridDbKey] = useState(settings.metadata.steamGridDbApiKey || '');
  const [rawgKey, setRawgKey] = useState(settings.metadata.rawgApiKey || '');
  const [igdbClientId, setIgdbClientId] = useState(settings.metadata.igdbClientId || '');
  const [igdbClientSecret, setIgdbClientSecret] = useState(settings.metadata.igdbClientSecret || '');
  const [theGamesDbKey, setTheGamesDbKey] = useState(settings.metadata.theGamesDbApiKey || '');
  const [ubisoftPassword, setUbisoftPassword] = useState('');
  const [ubisoftSavedMsg, setUbisoftSavedMsg] = useState<string | null>(null);
  const [savedKeyMsg, setSavedKeyMsg] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [fseStatusMsg, setFseStatusMsg] = useState<string | null>(null);
  const [fseBusy, setFseBusy] = useState(false);
  const [availableDrives, setAvailableDrives] = useState<SystemDrive[]>([]);
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState(false);

  const [focusedRowIndex, setFocusedRowIndex] = useState<number>(0);
  const settingsBodyRef = React.useRef<HTMLDivElement>(null);

  const fetchDrives = async () => {
    try {
      const res = await fetch('/api/drives');
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.drives)) {
          setAvailableDrives(data.drives);
        }
      }
    } catch (e) {
      console.warn('Could not query drives in SettingsModal', e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchDrives();
      setFocusedRowIndex(0);
      setSteamGridDbKey(settings.metadata.steamGridDbApiKey || '');
      setRawgKey(settings.metadata.rawgApiKey || '');
      setIgdbClientId(settings.metadata.igdbClientId || '');
      setIgdbClientSecret(settings.metadata.igdbClientSecret || '');
      setTheGamesDbKey(settings.metadata.theGamesDbApiKey || '');
      setSavedKeyMsg(false);
    }
  }, [isOpen, settings.metadata]);

  useEffect(() => {
    if (!isOpen) return;
    const el = document.querySelector(`[data-settings-row="${focusedRowIndex}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isOpen, focusedRowIndex, activeTab]);

  const activeTabRef = React.useRef(activeTab);
  const focusedRowIndexRef = React.useRef(focusedRowIndex);
  const availableDrivesRef = React.useRef(availableDrives);
  const settingsActionsRef = React.useRef({
    onRescanLibrary,
    onClose,
    onUpdateSettings,
    settings,
    steamGridDbKey,
    rawgKey,
    igdbClientId,
    igdbClientSecret,
    theGamesDbKey,
  });

  useEffect(() => {
    activeTabRef.current = activeTab;
    focusedRowIndexRef.current = focusedRowIndex;
    availableDrivesRef.current = availableDrives;
    settingsActionsRef.current = {
      onRescanLibrary,
      onClose,
      onUpdateSettings,
      settings,
      steamGridDbKey,
      rawgKey,
      igdbClientId,
      igdbClientSecret,
      theGamesDbKey,
    };
  });

  const handleRegisterNativeFse = async (action: 'register' | 'unregister') => {
    if (!onRegisterFseHome || fseBusy) return;
    setFseBusy(true);
    setFseStatusMsg(action === 'register' ? 'Registering AllyDeck Sparse Identity Package...' : 'Restoring standard Windows Home App...');
    const res = await onRegisterFseHome(action);
    setFseBusy(false);
    if (res.success) {
      soundEngine.playSuccess();
      setFseStatusMsg(
        action === 'register'
          ? 'AllyDeck registered as your native Windows 11 FSE Home App (No AnyFSE required)!'
          : 'Restored default Windows Gaming Home App.'
      );
    } else {
      setFseStatusMsg(res.error || 'Operation cancelled or failed.');
    }
    setTimeout(() => setFseStatusMsg(null), 5000);
  };

  const getTabMaxRows = (tab: SettingsTab, driveCount: number) => {
    switch (tab) {
      case 'layout': return 5;
      case 'drives': return Math.max(1, 1 + driveCount + 2);
      case 'stores': return 5;
      case 'fse': return 4;
      case 'metadata': return 6;
      case 'general': return 3;
      default: return 4;
    }
  };

  const handleHorizontalNav = (dir: 'left' | 'right') => {
    const s = settingsActionsRef.current.settings;
    const update = settingsActionsRef.current.onUpdateSettings;
    const currentTab = activeTabRef.current;
    const currentRow = focusedRowIndexRef.current;
    soundEngine.playNavMove();

    if (currentTab === 'layout') {
      const layout = s.layout || {
        mode: 'carousel',
        cardShape: 'vertical',
        cardSize: 'M',
        columnsAuto: true,
        manualColumns: 5,
        heroMode: 'on',
      };

      if (currentRow === 0) {
        const nextMode = dir === 'left' ? 'carousel' : 'grid';
        update({ ...s, layout: { ...layout, mode: nextMode } });
      } else if (currentRow === 1) {
        const nextShape = dir === 'left' ? 'vertical' : 'square';
        update({ ...s, layout: { ...layout, cardShape: nextShape } });
      } else if (currentRow === 2) {
        const sizes: ('S' | 'M' | 'L')[] = ['S', 'M', 'L'];
        const curIdx = sizes.indexOf(layout.cardSize || 'M');
        const nextIdx = dir === 'left' ? Math.max(0, curIdx - 1) : Math.min(2, curIdx + 1);
        update({ ...s, layout: { ...layout, cardSize: sizes[nextIdx] } });
      } else if (currentRow === 3) {
        if (layout.columnsAuto) {
          if (dir === 'right') {
            update({ ...s, layout: { ...layout, columnsAuto: false, manualColumns: 5 } });
          }
        } else {
          const delta = dir === 'left' ? -1 : 1;
          const nextCols = Math.max(3, Math.min(10, (layout.manualColumns || 5) + delta));
          update({ ...s, layout: { ...layout, manualColumns: nextCols } });
        }
      } else if (currentRow === 4) {
        const modes: ('on' | 'compact' | 'off')[] = ['on', 'compact', 'off'];
        const curIdx = modes.indexOf(layout.heroMode || 'on');
        const nextIdx = dir === 'left' ? Math.max(0, curIdx - 1) : Math.min(2, curIdx + 1);
        const nextHeroMode = modes[nextIdx];
        update({ ...s, layout: { ...layout, heroMode: nextHeroMode } });
      }
    } else if (currentTab === 'stores') {
      if (currentRow === 0) update({ ...s, scanner: { ...s.scanner, steamEnabled: dir === 'right' } });
      else if (currentRow === 1) update({ ...s, scanner: { ...s.scanner, epicEnabled: dir === 'right' } });
      else if (currentRow === 2) update({ ...s, scanner: { ...s.scanner, gogEnabled: dir === 'right' } });
      else if (currentRow === 3) update({ ...s, scanner: { ...s.scanner, xboxEnabled: dir === 'right' } });
    } else if (currentTab === 'general') {
      if (currentRow === 0) update({ ...s, soundEnabled: dir === 'right' });
      else if (currentRow === 1) update({ ...s, fse: { ...s.fse, isFseEnabled: dir === 'right' } });
    }
  };

  const handleRowAction = (currentRow: number, currentTab: SettingsTab) => {
    const s = settingsActionsRef.current.settings;
    const update = settingsActionsRef.current.onUpdateSettings;
    const drives = availableDrivesRef.current;
    soundEngine.playSelect();

    if (currentTab === 'layout') {
      const layout = s.layout || {
        mode: 'carousel',
        cardShape: 'vertical',
        cardSize: 'M',
        columnsAuto: true,
        manualColumns: 5,
        heroMode: 'on',
      };
      if (currentRow === 0) {
        update({ ...s, layout: { ...layout, mode: layout.mode === 'grid' ? 'carousel' : 'grid' } });
      } else if (currentRow === 1) {
        const nextShape = (layout.cardShape || 'vertical') === 'vertical' ? 'square' : 'vertical';
        update({ ...s, layout: { ...layout, cardShape: nextShape } });
      } else if (currentRow === 2) {
        const sizes: ('S' | 'M' | 'L')[] = ['S', 'M', 'L'];
        const cur = sizes.indexOf(layout.cardSize || 'M');
        update({ ...s, layout: { ...layout, cardSize: sizes[(cur + 1) % 3] } });
      } else if (currentRow === 3) {
        update({ ...s, layout: { ...layout, columnsAuto: !layout.columnsAuto } });
      } else if (currentRow === 4) {
        const modes: ('on' | 'compact' | 'off')[] = ['on', 'compact', 'off'];
        const cur = modes.indexOf(layout.heroMode || 'on');
        const nextHeroMode = modes[(cur + 1) % 3];
        update({ ...s, layout: { ...layout, heroMode: nextHeroMode } });
      }
    } else if (currentTab === 'stores') {
      if (currentRow === 0) {
        update({ ...s, scanner: { ...s.scanner, steamEnabled: !s.scanner.steamEnabled } });
      } else if (currentRow === 1) {
        update({ ...s, scanner: { ...s.scanner, epicEnabled: !s.scanner.epicEnabled } });
      } else if (currentRow === 2) {
        update({ ...s, scanner: { ...s.scanner, gogEnabled: s.scanner.gogEnabled === false ? true : false } });
      } else if (currentRow === 3) {
        update({ ...s, scanner: { ...s.scanner, xboxEnabled: !s.scanner.xboxEnabled } });
      }
    } else if (currentTab === 'drives') {
      if (currentRow === 0) {
        settingsActionsRef.current.onRescanLibrary();
      } else if (currentRow >= 1 && currentRow <= drives.length) {
        const drive = drives[currentRow - 1];
        if (drive) toggleDrive(drive.root);
      } else if (currentRow === drives.length + 1) {
        handleBrowseFolder();
      } else if (currentRow === drives.length + 2) {
        handleNativeBrowseFolder();
      }
    } else if (currentTab === 'fse') {
      if (currentRow === 0) {
        void handleRegisterNativeFse('register');
      } else if (currentRow === 1) {
        if (onSetFseMode) {
          void onSetFseMode(!hardware?.fseActive);
        }
      } else if (currentRow === 2) {
        update({
          ...s,
          fse: { ...s.fse, suspendLauncherOnGame: !s.fse.suspendLauncherOnGame },
        });
      } else if (currentRow === 3) {
        void handleRegisterNativeFse('unregister');
      }
    } else if (currentTab === 'metadata') {
      const { steamGridDbKey, rawgKey, igdbClientId, igdbClientSecret, theGamesDbKey } = settingsActionsRef.current;
      update({
        ...s,
        metadata: {
          ...s.metadata,
          steamGridDbApiKey: steamGridDbKey,
          rawgApiKey: rawgKey,
          igdbClientId: igdbClientId,
          igdbClientSecret: igdbClientSecret,
          theGamesDbApiKey: theGamesDbKey,
        }
      });
      soundEngine.playSelect();
      setSavedKeyMsg(true);
      setTimeout(() => setSavedKeyMsg(false), 3000);
    } else if (currentTab === 'general') {
      if (currentRow === 0) {
        update({ ...s, soundEnabled: !s.soundEnabled });
      } else if (currentRow === 1) {
        update({ ...s, fse: { ...s.fse, isFseEnabled: !s.fse?.isFseEnabled } });
      } else if (currentRow === 2) {
        libraryManager.unhideAllGames();
        settingsActionsRef.current.onRescanLibrary();
      }
    }
  };

  // Keyboard Navigation Support
  useEffect(() => {
    if (!isOpen || isFolderPickerOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
        if (e.key === 'Escape') {
          e.preventDefault();
          (document.activeElement as HTMLElement).blur();
        }
        return;
      }

      const tabs: SettingsTab[] = ['layout', 'drives', 'stores', 'fse', 'metadata', 'general'];
      const curTabIdx = tabs.indexOf(activeTabRef.current);
      const drives = availableDrivesRef.current;
      const maxRows = getTabMaxRows(activeTabRef.current, drives.length);

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedRowIndex((r) => Math.max(0, r - 1));
        soundEngine.playNavMove();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedRowIndex((r) => Math.min(maxRows - 1, r + 1));
        soundEngine.playNavMove();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleHorizontalNav('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleHorizontalNav('right');
      } else if (e.key === 'PageUp' || e.key === '[') {
        e.preventDefault();
        const nextIdx = curTabIdx <= 0 ? tabs.length - 1 : curTabIdx - 1;
        setActiveTab(tabs[nextIdx]);
        setFocusedRowIndex(0);
        soundEngine.playNavMove();
      } else if (e.key === 'PageDown' || e.key === ']') {
        e.preventDefault();
        const nextIdx = curTabIdx >= tabs.length - 1 ? 0 : curTabIdx + 1;
        setActiveTab(tabs[nextIdx]);
        setFocusedRowIndex(0);
        soundEngine.playNavMove();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleRowAction(focusedRowIndexRef.current, activeTabRef.current);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        soundEngine.playBack();
        settingsActionsRef.current.onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isFolderPickerOpen]);

  // Full Gamepad Navigation Loop matching Command Center 1:1
  useEffect(() => {
    if (!isOpen || isFolderPickerOpen) return;

    let animId = 0;
    let lastNav = 0;
    let prevButtons: boolean[] = [];

    const poll = () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gamepads.find((g) => g && g.connected);
      const now = Date.now();

      if (!isAppInputActive()) {
        if (gp) prevButtons = gp.buttons.map(() => true);
        lastNav = now;
        animId = requestAnimationFrame(poll);
        return;
      }

      if (gp) {
        if (settingsBodyRef.current) {
          const rStickY = gp.axes[3] !== undefined ? gp.axes[3] : 0;
          if (Math.abs(rStickY) > 0.15) {
            settingsBodyRef.current.scrollTop += rStickY * 16;
          }
          const lStickY = gp.axes[1] !== undefined ? gp.axes[1] : 0;
          if (Math.abs(lStickY) > 0.55) {
            settingsBodyRef.current.scrollTop += lStickY * 12;
          }
        }

        const dUp = gp.buttons[12]?.pressed || gp.axes[1] < -0.5;
        const dDown = gp.buttons[13]?.pressed || gp.axes[1] > 0.5;
        const dLeft = gp.buttons[14]?.pressed || gp.axes[0] < -0.5;
        const dRight = gp.buttons[15]?.pressed || gp.axes[0] > 0.5;
        const bA = gp.buttons[0]?.pressed;
        const bB = gp.buttons[1]?.pressed;
        const bX = gp.buttons[2]?.pressed;
        const bLB = gp.buttons[4]?.pressed;
        const bRB = gp.buttons[5]?.pressed;

        const currentTab = activeTabRef.current;
        const currentRow = focusedRowIndexRef.current;
        const drives = availableDrivesRef.current;
        const maxRows = getTabMaxRows(currentTab, drives.length);

        if (now - lastNav > 190) {
          const tabs: SettingsTab[] = ['layout', 'drives', 'stores', 'fse', 'metadata', 'general'];
          if (bLB) {
            const cur = tabs.indexOf(activeTabRef.current);
            const nextIdx = cur <= 0 ? tabs.length - 1 : cur - 1;
            setActiveTab(tabs[nextIdx]);
            setFocusedRowIndex(0);
            soundEngine.playNavMove();
            lastNav = now;
          } else if (bRB) {
            const cur = tabs.indexOf(activeTabRef.current);
            const nextIdx = cur >= tabs.length - 1 ? 0 : cur + 1;
            setActiveTab(tabs[nextIdx]);
            setFocusedRowIndex(0);
            soundEngine.playNavMove();
            lastNav = now;
          } else if (dUp) {
            setFocusedRowIndex((r) => Math.max(0, r - 1));
            soundEngine.playNavMove();
            lastNav = now;
          } else if (dDown) {
            setFocusedRowIndex((r) => Math.min(maxRows - 1, r + 1));
            soundEngine.playNavMove();
            lastNav = now;
          } else if (dLeft) {
            handleHorizontalNav('left');
            lastNav = now;
          } else if (dRight) {
            handleHorizontalNav('right');
            lastNav = now;
          }
        }

        if (bA && !prevButtons[0]) {
          handleRowAction(currentRow, currentTab);
        }

        if (bX && !prevButtons[2]) {
          soundEngine.playSelect();
          settingsActionsRef.current.onRescanLibrary();
        }

        if (bB && !prevButtons[1]) {
          soundEngine.playBack();
          settingsActionsRef.current.onClose();
        }

        prevButtons = gp.buttons.map((b) => b.pressed);
      }

      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [isOpen, isFolderPickerOpen]);

  const handleBrowseFolder = () => {
    setIsFolderPickerOpen(true);
  };

  const handleNativeBrowseFolder = async () => {
    try {
      const res = await fetch('/api/browse-folder', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.path) {
          addFolder(data.path);
        }
      }
    } catch (e) {
      console.error('Native folder dialog failed', e);
      setIsFolderPickerOpen(true);
    }
  };

  const addFolder = (folderPath: string) => {
    const clean = folderPath.trim();
    if (!clean) return;
    const existing = settings.scanner.customFoldersToScan || [];
    if (!existing.includes(clean)) {
      const updated = {
        ...settings,
        scanner: {
          ...settings.scanner,
          customFoldersToScan: [...existing, clean],
        },
      };
      onUpdateSettings(updated);
    }
  };

  const removeFolder = (folderPath: string) => {
    const existing = settings.scanner.customFoldersToScan || [];
    onUpdateSettings({
      ...settings,
      scanner: {
        ...settings.scanner,
        customFoldersToScan: existing.filter(f => f !== folderPath),
      },
    });
  };

  const toggleDrive = (root: string) => {
    const current = settings.scanner.drivesToScan || [];
    const isPresent = current.includes(root);
    const updated = isPresent ? current.filter(r => r !== root) : [...current, root];
    onUpdateSettings({
      ...settings,
      scanner: {
        ...settings.scanner,
        drivesToScan: updated,
      },
    });
  };

  const toggleExtension = (ext: string) => {
    const current = settings.scanner.customExtensions || ['.exe', '.iso', '.chd', '.nsp', '.xci', '.bin', '.zip', '.rvz'];
    const isPresent = current.includes(ext);
    const updated = isPresent ? current.filter(e => e !== ext) : [...current, ext];
    onUpdateSettings({
      ...settings,
      scanner: {
        ...settings.scanner,
        customExtensions: updated,
      },
    });
  };

  if (!isOpen) return null;

  const downloadScript = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 3000);
  };

  return (
    <div
      onClick={() => {
        soundEngine.playBack();
        onClose();
      }}
      className="fixed inset-0 z-50 flex justify-start bg-black/60 backdrop-blur-sm animate-launch-fade select-none"
    >
      <div 
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] sm:max-w-[440px] h-full bg-[#090b10]/90 backdrop-blur-2xl border-r border-white/[0.08] flex flex-col shadow-2xl animate-slide-in-left overflow-hidden select-none"
      >
        {/* Pinned Top Header & Navigation Tabs */}
        <div className="p-4 sm:p-5 pb-3.5 border-b border-white/[0.08] shrink-0 space-y-3.5">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="live-beacon" />
              <div>
                <h2 className="font-display text-base font-bold text-white tracking-tight">
                  System settings
                </h2>
                <span className="text-xs text-white/50 block mt-0.5">
                  Display, storage, store integrations & metadata
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                soundEngine.playBack();
                onClose();
              }}
              className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center text-white/70 hover:text-white transition-all cursor-pointer border border-white/[0.08]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Category Navigation Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
            {TABS_CONFIG.map((t) => {
              const isActive = activeTab === t.id;
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setActiveTab(t.id);
                    setFocusedRowIndex(0);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/[0.15]'
                      : 'text-white/55 hover:text-white/90 hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Settings Body */}
        <div 
          ref={settingsBodyRef}
          className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 min-h-0"
          style={{ scrollbarWidth: 'none' }}
        >
          {/* TAB 1: DISPLAY (Layout & UI Scale) */}
          {activeTab === 'layout' && (
            <div className="space-y-3.5">
              {/* Row 0: Library Mode */}
              <div 
                data-settings-row="0" 
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                  focusedRowIndex === 0 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/80 flex items-center gap-1.5">
                    <LayoutGrid className="w-3.5 h-3.5 text-white/60" />
                    <span>Library view</span>
                  </span>
                  <span className="text-xs font-medium text-white/60 capitalize">
                    {settings.layout?.mode || 'carousel'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playSelect();
                      onUpdateSettings({
                        ...settings,
                        layout: { ...(settings.layout || { cardSize: 'M', columnsAuto: true, manualColumns: 5, heroMode: 'on' }), mode: 'carousel' }
                      });
                    }}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center transition-all cursor-pointer ${
                      settings.layout?.mode !== 'grid'
                        ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    Carousel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playSelect();
                      onUpdateSettings({
                        ...settings,
                        layout: { ...(settings.layout || { cardSize: 'M', columnsAuto: true, manualColumns: 5, heroMode: 'on' }), mode: 'grid' }
                      });
                    }}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center transition-all cursor-pointer ${
                      settings.layout?.mode === 'grid'
                        ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    Grid view
                  </button>
                </div>
              </div>

              {/* Row 1: Cover Aspect Ratio: Vertical vs Square (Xbox) */}
              <div 
                data-settings-row="1" 
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                  focusedRowIndex === 1 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/80">
                    Cover aspect ratio
                  </span>
                  <span className="text-xs font-medium text-white/60">
                    {(settings.layout?.cardShape || 'vertical') === 'square' ? 'Square (Xbox 1:1)' : 'Vertical (Poster 2:3)'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playSelect();
                      onUpdateSettings({
                        ...settings,
                        layout: { ...(settings.layout || { mode: 'carousel', cardSize: 'M', columnsAuto: true, manualColumns: 5, heroMode: 'on' }), cardShape: 'vertical' }
                      });
                    }}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center transition-all cursor-pointer ${
                      (settings.layout?.cardShape || 'vertical') === 'vertical'
                        ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    Vertical (Poster 2:3)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playSelect();
                      onUpdateSettings({
                        ...settings,
                        layout: { ...(settings.layout || { mode: 'carousel', cardSize: 'M', columnsAuto: true, manualColumns: 5, heroMode: 'on' }), cardShape: 'square' }
                      });
                    }}
                    className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center transition-all cursor-pointer ${
                      settings.layout?.cardShape === 'square'
                        ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    Square (Xbox 1:1)
                  </button>
                </div>
              </div>

              {/* Row 2: Card Sizing S / M / L */}
              <div 
                data-settings-row="2" 
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                  focusedRowIndex === 2 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/80">
                    Card scale
                  </span>
                  <span className="text-xs font-medium text-white/60">
                    {settings.layout?.cardSize === 'S' ? 'Small' : settings.layout?.cardSize === 'L' ? 'Large' : 'Medium'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                  {(['S', 'M', 'L'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        soundEngine.playSelect();
                        onUpdateSettings({
                          ...settings,
                          layout: { ...(settings.layout || { mode: 'carousel', columnsAuto: true, manualColumns: 5, heroMode: 'on' }), cardSize: s }
                        });
                      }}
                      className={`py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        (settings.layout?.cardSize || 'M') === s
                          ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                          : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                      }`}
                    >
                      {s === 'S' ? 'Small' : s === 'M' ? 'Medium' : 'Large'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 3: Grid Columns Auto / Manual */}
              <div 
                data-settings-row="3" 
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                  focusedRowIndex === 3 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/80">
                    Grid columns
                  </span>
                  <span className="text-xs font-medium text-white/60">
                    {settings.layout?.columnsAuto !== false ? 'Responsive' : `${settings.layout?.manualColumns || 5} columns`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playSelect();
                      onUpdateSettings({
                        ...settings,
                        layout: {
                          ...(settings.layout || { mode: 'carousel', cardSize: 'M', heroMode: 'on', manualColumns: 5 }),
                          columnsAuto: !(settings.layout?.columnsAuto !== false)
                        }
                      });
                    }}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer border ${
                      settings.layout?.columnsAuto !== false
                        ? 'bg-white/[0.14] text-white font-semibold shadow-sm border-white/15'
                        : 'bg-black/40 border-white/[0.08] text-white/75 hover:text-white'
                    }`}
                  >
                    {settings.layout?.columnsAuto !== false ? 'Auto columns' : 'Manual count'}
                  </button>
                  {settings.layout?.columnsAuto === false && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playNavMove();
                          onUpdateSettings({
                            ...settings,
                            layout: {
                              ...settings.layout!,
                              manualColumns: Math.max(3, (settings.layout?.manualColumns || 5) - 1)
                            }
                          });
                        }}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center font-semibold text-white cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono text-xs font-semibold text-white w-6 text-center">
                        {settings.layout?.manualColumns || 5}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playNavMove();
                          onUpdateSettings({
                            ...settings,
                            layout: {
                              ...settings.layout!,
                              manualColumns: Math.min(10, (settings.layout?.manualColumns || 5) + 1)
                            }
                          });
                        }}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center font-semibold text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 4: Hero Spotlight */}
              <div 
                data-settings-row="4" 
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                  focusedRowIndex === 4 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/80">
                    Hero spotlight
                  </span>
                  <span className="text-xs font-medium text-white/60 capitalize">
                    {settings.layout?.heroMode || 'on'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                  {(['on', 'compact', 'off'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        soundEngine.playSelect();
                        onUpdateSettings({
                          ...settings,
                          layout: {
                            ...(settings.layout || { mode: 'carousel', cardSize: 'M', columnsAuto: true, manualColumns: 5 }),
                            heroMode: m,
                          }
                        });
                      }}
                      className={`py-1.5 rounded-lg text-xs font-medium capitalize transition-all cursor-pointer ${
                        (settings.layout?.heroMode || 'on') === m
                          ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                          : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STORAGE (Drives & Directories) */}
          {activeTab === 'drives' && (
            <div className="space-y-3.5">
              {/* Row 0: Scan Trigger */}
              <div 
                data-settings-row="0"
                onClick={onRescanLibrary}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 0 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-semibold text-white">
                    Library scanner
                  </div>
                  <div className="text-[11px] text-white/50 truncate mt-0.5">
                    {scanStatus || 'Scan mounted storage and launchers'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isScanning}
                  className="px-3 py-1.5 rounded-xl console-btn-primary text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  <span>{isScanning ? 'Scanning' : 'Scan now'}</span>
                </button>
              </div>

              {/* Mounted Drives */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-white/60 px-0.5">
                  Mounted drives
                </div>
                {availableDrives.map((d, idx) => {
                  const isSelected = (settings.scanner.drivesToScan || []).includes(d.root);
                  const rowNum = 1 + idx;
                  const isFocused = focusedRowIndex === rowNum;
                  return (
                    <div
                      key={d.root}
                      data-settings-row={String(rowNum)}
                      onClick={() => toggleDrive(d.root)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                        isFocused
                          ? 'border-white/50 bg-white/[0.08] ring-2 ring-white/40'
                          : isSelected
                          ? 'bg-white/[0.04] border-white/25'
                          : 'bg-white/[0.02] border-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <HardDrive className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-white/40'}`} />
                        <span className="font-mono text-xs font-semibold text-white">Drive {d.root}</span>
                        {d.freeGB !== undefined && (
                          <span className="text-[11px] font-mono text-white/45">{d.freeGB} GB free</span>
                        )}
                      </div>
                      <div className={`w-4 h-4 rounded-md flex items-center justify-center transition-colors ${isSelected ? 'bg-rose-600 text-white' : 'border border-white/20 bg-black/30'}`}>
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Custom Folders */}
              <div className="space-y-2.5 pt-1">
                <div className="text-xs font-medium text-white/60 px-0.5">
                  Custom game & ROM folders
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-settings-row={String(1 + availableDrives.length)}
                    onClick={handleBrowseFolder}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      focusedRowIndex === 1 + availableDrives.length
                        ? 'border-white/50 bg-white/15 text-white ring-2 ring-white/40'
                        : 'bg-white/[0.03] border-white/[0.08] text-white/85 hover:bg-white/[0.07]'
                    }`}
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-white/70" />
                    <span>Browse folders</span>
                  </button>
                  <button
                    type="button"
                    data-settings-row={String(2 + availableDrives.length)}
                    onClick={handleNativeBrowseFolder}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium cursor-pointer transition-all ${
                      focusedRowIndex === 2 + availableDrives.length
                        ? 'border-white/50 bg-white/15 text-white ring-2 ring-white/40'
                        : 'bg-white/[0.03] border-white/[0.08] text-white/85 hover:bg-white/[0.07]'
                    }`}
                  >
                    System dialog
                  </button>
                </div>

                {(settings.scanner.customFoldersToScan || []).length > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    {(settings.scanner.customFoldersToScan || []).map((f) => (
                      <div key={f} className="flex items-center justify-between px-3 py-2 rounded-xl bg-black/35 border border-white/[0.06] text-xs font-mono">
                        <span className="truncate max-w-[260px] text-white/85" title={f}>{f}</span>
                        <button onClick={() => removeFolder(f)} className="text-white/40 hover:text-rose-400 p-0.5 cursor-pointer transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                  <div className="text-xs font-medium text-white/60">
                    File extensions
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['.exe', '.iso', '.chd', '.nsp', '.xci', '.bin', '.zip', '.rvz'].map((ext) => {
                      const isSelected = (settings.scanner.customExtensions || ['.exe', '.iso', '.chd', '.nsp', '.xci', '.bin', '.zip', '.rvz']).includes(ext);
                      return (
                        <button
                          key={ext}
                          type="button"
                          onClick={() => toggleExtension(ext)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-mono font-medium transition-all cursor-pointer border ${
                            isSelected
                              ? 'bg-white/[0.14] text-white border-white/20 font-semibold'
                              : 'bg-white/[0.03] border-white/[0.06] text-white/50 hover:text-white'
                          }`}
                        >
                          {ext}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Direct Manual Executable Import */}
                {onAddManualGame && (
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white/60">Add standalone executable</span>
                      <span className="text-[11px] text-emerald-400 font-medium">Direct import</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playSelect();
                        onAddManualGame();
                      }}
                      className="w-full py-2.5 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 active:scale-95 text-emerald-200 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Select executable (.exe or .lnk)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: STORES (Steam, Epic, GOG, Xbox) */}
          {activeTab === 'stores' && (
            <div className="space-y-2.5">
              {[
                { key: 'steamEnabled', label: 'Steam Library', desc: 'Auto-detect Steam manifests and installed apps', value: settings.scanner.steamEnabled, row: 0 },
                { key: 'epicEnabled', label: 'Epic Games Store', desc: 'Auto-detect Epic Games manifests', value: settings.scanner.epicEnabled, row: 1 },
                { key: 'gogEnabled', label: 'GOG Galaxy & Offline', desc: 'Detect GOG registry entries and installers', value: settings.scanner.gogEnabled !== false, row: 2 },
                { key: 'xboxEnabled', label: 'Xbox & Game Pass', desc: 'Scan Windows XboxGames directories', value: settings.scanner.xboxEnabled, row: 3 },
              ].map((st) => (
                <div
                  key={st.key}
                  data-settings-row={String(st.row)}
                  onClick={() => {
                    soundEngine.playSelect();
                    onUpdateSettings({
                      ...settings,
                      scanner: { ...settings.scanner, [st.key]: !st.value }
                    });
                  }}
                  className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                    focusedRowIndex === st.row 
                      ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                      : 'border-white/[0.08]'
                  }`}
                >
                  <div className="pr-3">
                    <div className="text-xs font-semibold text-white">{st.label}</div>
                    <div className="text-[11px] text-white/50 mt-0.5">{st.desc}</div>
                  </div>
                  <div className={`w-9 h-5 rounded-full p-0.5 transition-all shrink-0 ${st.value ? 'bg-rose-600' : 'bg-white/15'}`}>
                    <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-all ${st.value ? 'translate-x-4' : 'translate-x-0'}`} />
                  </div>
                </div>
              ))}

              {/* Row 4: Ubisoft Connect Legacy Auto-Login Vault (Windows DPAPI Encrypted) */}
              <div
                data-settings-row="4"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2.5 transition-all ${
                  focusedRowIndex === 4
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40'
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Key className="w-3.5 h-3.5 text-sky-400" />
                    <span className="text-xs font-semibold text-white">Ubisoft Connect Legacy Auto-Login Vault</span>
                  </div>
                  <span
                    className={`text-[10.5px] px-2 py-0.5 rounded-md border font-medium ${
                      hardware?.ubisoftVaultConfigured
                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                        : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                    }`}
                  >
                    {hardware?.ubisoftVaultConfigured ? 'Vault Active (Auto-Fill On)' : 'Not Configured'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50 leading-relaxed">
                  Encrypts your Ubisoft password with Windows DPAPI. Whenever a legacy Ubisoft Connect prompt (<code className="font-mono text-white/75">upc.exe</code>) appears during launch, AllyDeck automatically fills and submits it while keeping playtime tracking active.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    placeholder={
                      hardware?.ubisoftVaultConfigured
                        ? '•••••••••••• (Saved in Windows DPAPI Vault — enter new to replace)'
                        : 'Enter Ubisoft Connect password...'
                    }
                    value={ubisoftPassword}
                    onChange={(e) => setUbisoftPassword(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!onSaveUbisoftPassword || !ubisoftPassword.trim()) return;
                      soundEngine.playSelect();
                      const ok = await onSaveUbisoftPassword(ubisoftPassword);
                      if (ok) {
                        setUbisoftPassword('');
                        setUbisoftSavedMsg('Ubisoft password encrypted & saved to DPAPI vault!');
                        setTimeout(() => setUbisoftSavedMsg(null), 4000);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-all cursor-pointer shrink-0"
                  >
                    Save
                  </button>
                  {hardware?.ubisoftVaultConfigured && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!onSaveUbisoftPassword) return;
                        soundEngine.playBack();
                        await onSaveUbisoftPassword('');
                        setUbisoftPassword('');
                        setUbisoftSavedMsg('Ubisoft vault cleared.');
                        setTimeout(() => setUbisoftSavedMsg(null), 3000);
                      }}
                      className="px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/70 hover:text-white text-xs font-medium transition-all cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {ubisoftSavedMsg && (
                  <div className="text-[11px] text-emerald-300 flex items-center gap-1.5 pt-0.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{ubisoftSavedMsg}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: SYSTEM (Native Windows 11 FSE Home Shell & Console OS Integration) */}
          {activeTab === 'fse' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Shield className="w-3.5 h-3.5 text-rose-400" />
                    <span>Native Windows 11 FSE Home Shell</span>
                  </div>
                  <span
                    className={`text-[10.5px] px-2 py-0.5 rounded-md border font-medium ${
                      hardware?.fseHomeRegistered
                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                        : 'text-amber-300 bg-amber-500/15 border-amber-500/30'
                    }`}
                  >
                    {hardware?.fseHomeRegistered ? 'Native FSE Home Active' : 'Using External / Xbox Home'}
                  </span>
                </div>
                <p className="text-xs text-white/55 leading-relaxed">
                  Registers AllyDeck directly with Windows 11’s <code className="font-mono text-white/80">windows.gamingApp</code> Full Screen Experience API (<code className="font-mono text-white/80">Antigravity.AllyDeck</code>)—eliminating AnyFSE and Xbox App boot overhead while keeping Game Bar and store protocols intact.
                </p>
              </div>

              {/* Row 0: Register AllyDeck as Native Windows 11 FSE Home App */}
              <button
                type="button"
                data-settings-row="0"
                disabled={fseBusy}
                onClick={() => void handleRegisterNativeFse('register')}
                className={`w-full p-3.5 rounded-2xl border text-xs font-medium text-left transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 0
                    ? 'border-white/50 bg-white/[0.12] ring-2 ring-white/40 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-white/85 hover:bg-white/[0.06]'
                }`}
              >
                <div className="pr-3">
                  <span className="font-semibold text-white block">
                    {hardware?.fseHomeRegistered
                      ? 'Re-apply AllyDeck as Native FSE Home App'
                      : 'Set AllyDeck as Native Windows 11 FSE Home App'}
                  </span>
                  <span className="text-[11px] text-white/50 block mt-0.5">
                    Registers Sparse Identity Package & enables direct FSE boot (replaces AnyFSE)
                  </span>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-300 text-[11px] font-semibold shrink-0">
                  {fseBusy ? 'Working…' : hardware?.fseHomeRegistered ? 'Registered' : 'Install'}
                </span>
              </button>

              {/* Row 1: Live Toggle Windows 11 FSE Mode */}
              <div
                data-settings-row="1"
                onClick={() => {
                  soundEngine.playSelect();
                  if (onSetFseMode) void onSetFseMode(!hardware?.fseActive);
                }}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 1
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40'
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Windows 11 Full Screen Experience (FSE) Posture</div>
                  <div className="text-[11px] text-white/50 mt-0.5">
                    Live switch between Console FSE mode and Windows Desktop (<code className="font-mono">SetGamingFullScreenExperience</code>)
                  </div>
                </div>
                <div className={`w-9 h-5 rounded-full p-0.5 transition-all shrink-0 ${hardware?.fseActive ? 'bg-emerald-500' : 'bg-white/15'}`}>
                  <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-all ${hardware?.fseActive ? 'translate-x-4' : 'translate-x-0'}`} />
                </div>
              </div>

              {/* Row 2: EcoQoS Game Handoff */}
              <div
                data-settings-row="2"
                onClick={() => {
                  soundEngine.playSelect();
                  onUpdateSettings({
                    ...settings,
                    fse: { ...settings.fse, suspendLauncherOnGame: !settings.fse.suspendLauncherOnGame },
                  });
                }}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 2
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40'
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Zero-flash game handoff & EcoQoS suspension</div>
                  <div className="text-[11px] text-white/50 mt-0.5">
                    Waits for game window HWND before hiding AllyDeck and throttles background UI to 1 FPS while playing
                  </div>
                </div>
                <div className={`w-9 h-5 rounded-full p-0.5 transition-all shrink-0 ${settings.fse.suspendLauncherOnGame ? 'bg-rose-600' : 'bg-white/15'}`}>
                  <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-all ${settings.fse.suspendLauncherOnGame ? 'translate-x-4' : 'translate-x-0'}`} />
                </div>
              </div>

              {/* Row 3: Restore Default Windows Gaming Home */}
              <button
                type="button"
                data-settings-row="3"
                disabled={fseBusy}
                onClick={() => void handleRegisterNativeFse('unregister')}
                className={`w-full p-3.5 rounded-2xl border text-xs font-medium text-left transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 3
                    ? 'border-white/50 bg-white/[0.12] ring-2 ring-white/40 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-white/85 hover:bg-white/[0.06]'
                }`}
              >
                <div>
                  <span className="font-semibold text-white block">Restore default Windows desktop / Xbox Home</span>
                  <span className="text-[11px] text-white/45">Unregisters AllyDeck FSE identity and restores standard Windows startup</span>
                </div>
                <RefreshCw className="w-4 h-4 text-white/55 shrink-0" />
              </button>

              {fseStatusMsg && (
                <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl py-2 px-3 flex items-center gap-2 justify-center">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{fseStatusMsg}</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: METADATA & PROVIDERS */}
          {activeTab === 'metadata' && (
            <div className="space-y-3">
              {/* Architecture Info Card */}
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Key className="w-3.5 h-3.5 text-amber-400" />
                    <span>Multi-store metadata engine</span>
                  </div>
                  <span className="text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20 font-medium">
                    Built-in
                  </span>
                </div>
                <p className="text-xs text-white/55 leading-relaxed">
                  Queries Steam, GOG, and Epic Games Store in parallel for box art, hero banners, transparent logos, and studio attribution without requiring API keys.
                </p>
                <div className="grid grid-cols-3 gap-2 pt-0.5 text-xs">
                  <div className="flex items-center gap-1.5 text-white/85 bg-black/35 border border-white/[0.06] px-2.5 py-1.5 rounded-xl">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="font-medium truncate">Steam</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-white/85 bg-black/35 border border-white/[0.06] px-2.5 py-1.5 rounded-xl">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                    <span className="font-medium truncate">GOG</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-white/85 bg-black/35 border border-white/[0.06] px-2.5 py-1.5 rounded-xl">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                    <span className="font-medium truncate">Epic</span>
                  </div>
                </div>
              </div>

              {/* Row 0: SteamGridDB API Key */}
              <div 
                data-settings-row="0"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2 transition-all ${
                  focusedRowIndex === 0 ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">SteamGridDB API key</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-md border font-medium ${
                    steamGridDbKey
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                  }`}>
                    {steamGridDbKey ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Community vertical box art, hero banners, and custom logos.
                </p>
                <input
                  type="password"
                  placeholder="Paste SteamGridDB API key..."
                  value={steamGridDbKey}
                  onChange={(e) => setSteamGridDbKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                />
              </div>

              {/* Row 1: RAWG Video Games Database */}
              <div 
                data-settings-row="1"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2 transition-all ${
                  focusedRowIndex === 1 ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">RAWG API key</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-md border font-medium ${
                    rawgKey
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                  }`}>
                    {rawgKey ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Expanded database for game synopses, studios, Metacritic scores, and release dates.
                </p>
                <input
                  type="password"
                  placeholder="Paste RAWG API key..."
                  value={rawgKey}
                  onChange={(e) => setRawgKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                />
              </div>

              {/* Row 2: IGDB Client ID */}
              <div 
                data-settings-row="2"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2 transition-all ${
                  focusedRowIndex === 2 ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">IGDB client ID</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-md border font-medium ${
                    igdbClientId && igdbClientSecret
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                  }`}>
                    {igdbClientId ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Twitch developer client ID for IGDB lookups.
                </p>
                <input
                  type="text"
                  placeholder="Enter Twitch client ID..."
                  value={igdbClientId}
                  onChange={(e) => setIgdbClientId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                />
              </div>

              {/* Row 3: IGDB Client Secret */}
              <div 
                data-settings-row="3"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2 transition-all ${
                  focusedRowIndex === 3 ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">IGDB client secret</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-md border font-medium ${
                    igdbClientSecret
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                  }`}>
                    {igdbClientSecret ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Twitch OAuth client secret token for IGDB API queries.
                </p>
                <input
                  type="password"
                  placeholder="Enter Twitch client secret..."
                  value={igdbClientSecret}
                  onChange={(e) => setIgdbClientSecret(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                />
              </div>

              {/* Row 4: TheGamesDB API Key */}
              <div 
                data-settings-row="4"
                className={`p-3.5 rounded-2xl bg-white/[0.03] border space-y-2 transition-all ${
                  focusedRowIndex === 4 ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">TheGamesDB API key</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-md border font-medium ${
                    theGamesDbKey
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-white/45 bg-white/[0.03] border-white/[0.06]'
                  }`}>
                    {theGamesDbKey ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Metadata for retro games, console ROMs, and emulator libraries.
                </p>
                <input
                  type="password"
                  placeholder="Paste TheGamesDB API key..."
                  value={theGamesDbKey}
                  onChange={(e) => setTheGamesDbKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-white/40 focus:outline-none select-text"
                />
              </div>

              {/* Row 5: Save All Keys */}
              <button
                type="button"
                data-settings-row="5"
                onClick={() => {
                  soundEngine.playSelect();
                  onUpdateSettings({
                    ...settings,
                    metadata: {
                      ...settings.metadata,
                      steamGridDbApiKey: steamGridDbKey,
                      rawgApiKey: rawgKey,
                      igdbClientId: igdbClientId,
                      igdbClientSecret: igdbClientSecret,
                      theGamesDbApiKey: theGamesDbKey,
                    }
                  });
                  setSavedKeyMsg(true);
                  setTimeout(() => setSavedKeyMsg(false), 3000);
                }}
                className={`w-full py-2.5 rounded-xl text-xs font-semibold console-btn-primary text-white shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  focusedRowIndex === 5 ? 'ring-2 ring-white/70 scale-[1.01]' : ''
                }`}
              >
                <ControllerBadge button="A" size="sm" />
                <span>Save metadata keys</span>
              </button>

              {savedKeyMsg && (
                <div className="text-xs text-emerald-300 flex items-center gap-2 justify-center py-2 bg-emerald-500/10 border border-emerald-500/25 rounded-xl">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Metadata keys saved</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: AUDIO & PREFERENCES */}
          {activeTab === 'general' && (
            <div className="space-y-2.5">
              <div
                data-settings-row="0"
                onClick={() => {
                  soundEngine.playSelect();
                  onUpdateSettings({ ...settings, soundEnabled: !settings.soundEnabled });
                }}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 0 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Interface audio</div>
                  <div className="text-[11px] text-white/50 mt-0.5">Console navigation and selection sounds</div>
                </div>
                <div className={`w-9 h-5 rounded-full p-0.5 transition-all shrink-0 ${settings.soundEnabled ? 'bg-rose-600' : 'bg-white/15'}`}>
                  <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-all ${settings.soundEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                </div>
              </div>

              <div
                data-settings-row="1"
                onClick={() => {
                  soundEngine.playSelect();
                  onUpdateSettings({
                    ...settings,
                    fse: { ...settings.fse, isFseEnabled: !settings.fse?.isFseEnabled }
                  });
                }}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 1 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Full screen on startup</div>
                  <div className="text-[11px] text-white/50 mt-0.5">Launch directly into full-screen console mode</div>
                </div>
                <div className={`w-9 h-5 rounded-full p-0.5 transition-all shrink-0 ${settings.fse?.isFseEnabled ? 'bg-rose-600' : 'bg-white/15'}`}>
                  <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-all ${settings.fse?.isFseEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                </div>
              </div>

              <div
                data-settings-row="2"
                onClick={() => {
                  soundEngine.playSelect();
                  libraryManager.unhideAllGames();
                  onRescanLibrary();
                }}
                className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all flex items-center justify-between cursor-pointer ${
                  focusedRowIndex === 2 
                    ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                    : 'border-white/[0.08]'
                }`}
              >
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Restore hidden games</div>
                  <div className="text-[11px] text-white/50 mt-0.5">Unhide all previously dismissed titles</div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-white/85 shrink-0">
                  Restore
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Pinned Bottom Footer: Gamepad Hints */}
        <div className="p-4 sm:p-5 pt-3.5 border-t border-white/[0.08] bg-[#090b10]/95 backdrop-blur-md shrink-0">
          <div className="flex items-center justify-between text-[11px] text-white/45 px-1">
            <span className="flex items-center gap-1">
              <ControllerBadge button="LB" size="sm" />
              <ControllerBadge button="RB" size="sm" />
              <span>Tab</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="DPad" size="sm" />
              <span>Adjust</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="A" size="sm" />
              <span>Select</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="B" size="sm" />
              <span>Close</span>
            </span>
          </div>
        </div>
      </div>

      {/* In-App Interactive Folder Picker */}
      <FolderPickerModal
        isOpen={isFolderPickerOpen}
        onClose={() => setIsFolderPickerOpen(false)}
        onSelectFolder={(folderPath) => addFolder(folderPath)}
        availableDrives={availableDrives}
      />
    </div>
  );
};
