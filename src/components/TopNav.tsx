import React from 'react';
import { GameSource, HardwareState, SortOrder } from '../types';
import {
  Battery, BatteryCharging, BatteryWarning, Flame, ArrowUpDown,
  Search, SlidersHorizontal, Settings, Heart, Plus, X, Keyboard,
  PanelTop, PanelBottom
} from 'lucide-react';
import { ControllerBadge } from './ControllerBadge';
import { soundEngine } from '../services/sound/soundEngine';
import { APP_VERSION } from '../version';

interface TopNavProps {
  currentFilter: GameSource | 'all' | 'favorites';
  onSelectFilter: (filter: GameSource | 'all' | 'favorites') => void;
  hardware: HardwareState;
  onOpenSettings: () => void;
  onOpenQuickMenu: () => void;
  onOpenSearch: () => void;
  onChangeSearch?: (query: string) => void;
  onAddGame?: () => void;
  searchQuery: string;
  gameCount: number;
  sortOrder?: SortOrder;
  onCycleSort?: () => void;
  showFooter?: boolean;
  onToggleHeader?: () => void;
  onToggleFooter?: () => void;
}

const SORT_LABELS: Record<SortOrder, string> = {
  recent: 'Recent',
  playtime: 'Playtime',
  alphabetical: 'A–Z',
  added: 'Added',
};

export const TopNav: React.FC<TopNavProps> = ({
  currentFilter,
  onSelectFilter,
  hardware,
  onOpenSettings,
  onOpenQuickMenu,
  onOpenSearch,
  onChangeSearch,
  onAddGame,
  searchQuery,
  gameCount,
  sortOrder = 'recent',
  onCycleSort,
  showFooter = true,
  onToggleHeader,
  onToggleFooter,
}) => {
  const [timeStr, setTimeStr] = React.useState<string>('');

  React.useEffect(() => {
    const updateTime = () => {
      const d = new Date();
      setTimeStr(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  const activeTabRef = React.useRef<HTMLButtonElement>(null);
  const navRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (activeTabRef.current) {
      activeTabRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [currentFilter]);

  const tabs: { id: GameSource | 'all' | 'favorites'; label: string; count?: number; icon?: React.ReactNode }[] = [
    { id: 'all', label: 'Library', count: gameCount },
    { id: 'favorites', label: 'Favorites', icon: <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" /> },
    { id: 'steam', label: 'Steam' },
    { id: 'epic', label: 'Epic' },
    { id: 'xbox', label: 'Game Pass' },
    { id: 'gog', label: 'GOG' },
    { id: 'emulator', label: 'Emulation' },
    { id: 'sideload', label: 'Local' },
  ];

  return (
    <header className="h-[52px] px-4 md:px-6 flex items-center justify-between gap-3 z-30 bg-[#08090c]/90 backdrop-blur-2xl border-b border-white/[0.06] shrink-0 w-full max-w-full overflow-hidden">
      {/* Left: Brand & Category Navigation */}
      <div className="flex items-center gap-3.5 flex-1 min-w-0 overflow-hidden">
        {/* Brand Lockup */}
        <div className="flex items-center gap-2 shrink-0 select-none pr-1" title={`AllyDeck v${APP_VERSION}`}>
          <span className="live-beacon" title="System Active" />
          <span className="font-display font-bold text-sm tracking-tight text-white">
            AllyDeck
          </span>
          {hardware.deviceName?.includes('Ally') && (
            <span className="inline-flex items-center justify-center font-bold rounded bg-rose-600/90 text-white px-1.5 py-0.5 text-[10px] leading-none">
              ROG
            </span>
          )}
        </div>

        <div className="w-[1px] h-4 bg-white/[0.08] hidden sm:block shrink-0" />

        {/* Category Tabs with LB / RB Navigation */}
        <div className="flex items-center gap-1.5 flex-1 min-w-0 overflow-hidden relative">
          <ControllerBadge button="LB" size="sm" className="hidden md:inline-flex shrink-0 opacity-50" />
          
          <nav 
            ref={navRef}
            className="flex items-center gap-1 overflow-x-auto py-1 flex-1 min-w-0 scroll-smooth"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {tabs.map((tab) => {
              const isActive = currentFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={isActive ? activeTabRef : null}
                  onClick={() => {
                    soundEngine.playNavMove();
                    onSelectFilter(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[13px] whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 relative ${
                    isActive 
                      ? 'text-white font-semibold bg-white/[0.08]' 
                      : 'text-white/50 font-medium hover:text-white/85 hover:bg-white/[0.03]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className={`font-mono text-[11px] px-1.5 py-[1px] rounded-full ${
                      isActive ? 'bg-white/15 text-white' : 'bg-white/[0.05] text-white/45'
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <ControllerBadge button="RB" size="sm" className="hidden md:inline-flex shrink-0 opacity-50" />
        </div>
      </div>

      {/* Right: Inline Search, Controls & System Telemetry */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Inline Search Bar + Gamepad Virtual Keyboard Trigger */}
        <div className="relative flex items-center bg-white/[0.04] hover:bg-white/[0.06] focus-within:bg-[#11151e] focus-within:border-white/25 border border-white/[0.08] rounded-lg px-2.5 h-8 transition-all w-32 sm:w-44 md:w-52">
          <Search className="w-3.5 h-3.5 text-white/40 shrink-0 mr-1.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onChangeSearch?.(e.target.value)}
            placeholder="Filter library..."
            className="w-full bg-transparent text-xs text-white placeholder-white/35 focus:outline-none select-text"
          />
          {searchQuery ? (
            <button
              onClick={() => {
                soundEngine.playBack();
                onChangeSearch?.('');
              }}
              className="p-0.5 text-white/40 hover:text-white cursor-pointer shrink-0"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => {
                soundEngine.playDrawer();
                onOpenSearch();
              }}
              className="p-0.5 text-white/35 hover:text-white/80 cursor-pointer shrink-0 hidden sm:inline-flex"
              title="Open On-Screen Controller Keyboard"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Sort Order Selector */}
        {onCycleSort && (
          <button
            onClick={onCycleSort}
            className="h-8 flex items-center gap-1.5 px-2.5 text-xs text-white/75 hover:text-white transition-all shrink-0 cursor-pointer rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08]"
            title={`Sort order: ${SORT_LABELS[sortOrder] || 'Recent'} (Right Stick Click)`}
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-white/45" />
            <span className="hidden sm:inline font-medium">{SORT_LABELS[sortOrder] || 'Recent'}</span>
          </button>
        )}

        {/* Manual Add Game Button */}
        {onAddGame && (
          <button
            onClick={onAddGame}
            className="h-8 flex items-center gap-1.5 px-2.5 text-xs text-white/85 hover:text-white transition-all shrink-0 cursor-pointer rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08]"
            title="Add a local game executable (.exe or .lnk)"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden lg:inline font-medium">Add game</span>
          </button>
        )}

        <div className="w-[1px] h-4 bg-white/[0.08] hidden sm:block" />

        {/* System Thermals Alert (Warns if handheld CPU/GPU >= 80°C) */}
        {(() => {
          const maxTemp = Math.max(hardware.cpuTempC || 0, hardware.gpuTempC || 0);
          if (maxTemp >= 80) {
            return (
              <div 
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-300 shrink-0"
                title={`System temperature: ${maxTemp}°C`}
              >
                <Flame className="w-3.5 h-3.5 text-rose-400" />
                <span className="text-[11px] font-mono font-semibold">{maxTemp}°C</span>
              </div>
            );
          }
          return null;
        })()}

        {/* Power / Battery & TDP Metric */}
        {hardware.hasBattery !== false && (
          <div className="flex items-center gap-2 px-1 text-xs shrink-0">
            {hardware.isCharging ? (
              <div className="flex items-center gap-1">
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
              <div className="flex items-center gap-1">
                <Battery className="w-3.5 h-3.5 text-white/50" />
                <span className="text-white/80 font-mono font-medium">{hardware.batteryPercent}%</span>
              </div>
            )}

            {hardware.supportsTdp !== false && hardware.isHandheld && (
              <span className="text-white/60 hidden sm:inline font-mono text-[11px] border-l border-white/10 pl-2">
                {hardware.tdpWatts}W
              </span>
            )}
          </div>
        )}

        {/* Clock */}
        <div className="text-xs font-medium text-white/75 font-mono px-1 shrink-0 hidden sm:block">
          {timeStr}
        </div>

        <div className="w-[1px] h-4 bg-white/[0.08]" />

        {/* Header & Footer Quick Toggles */}
        {onToggleHeader && (
          <button
            onClick={() => {
              soundEngine.playSelect();
              onToggleHeader();
            }}
            className="h-8 w-8 hidden sm:flex items-center justify-center rounded-lg text-white/55 hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all shrink-0 cursor-pointer"
            title="Hide top navigation bar"
          >
            <PanelTop className="w-3.5 h-3.5" />
          </button>
        )}
        {onToggleFooter && (
          <button
            onClick={() => {
              soundEngine.playSelect();
              onToggleFooter();
            }}
            className={`h-8 w-8 hidden sm:flex items-center justify-center rounded-lg active:scale-95 transition-all shrink-0 cursor-pointer ${
              showFooter
                ? 'text-white/55 hover:text-white hover:bg-white/[0.08]'
                : 'text-rose-400 hover:text-rose-300 bg-rose-500/10'
            }`}
            title={showFooter ? 'Hide bottom footer bar' : 'Show bottom footer bar'}
          >
            <PanelBottom className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Settings */}
        <button
          onClick={() => {
            soundEngine.playDrawer();
            onOpenSettings();
          }}
          className="h-8 w-8 flex items-center justify-center rounded-lg text-white/65 hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all shrink-0 cursor-pointer"
          title="Settings (View button)"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Performance & Hardware Drawer */}
        <button
          onClick={() => {
            soundEngine.playDrawer();
            onOpenQuickMenu();
          }}
          className="h-8 px-2.5 flex items-center gap-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 transition-all text-white border border-white/[0.1] shrink-0 cursor-pointer"
          title="Performance & Hardware (Menu button)"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-white/85" />
          <span className="text-xs font-medium hidden xl:inline">Performance</span>
        </button>
      </div>
    </header>
  );
};
