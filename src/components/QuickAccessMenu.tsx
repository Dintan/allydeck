import React, { useState, useEffect } from 'react';
import { HardwareState, TdpProfile } from '../types';
import { 
  X, Zap, Gauge, Sun, Volume2, Battery, BatteryCharging, 
  Thermometer, Monitor, MonitorUp, Minus, Plus, Plug,
  ShieldCheck
} from 'lucide-react';
import { ControllerBadge } from './ControllerBadge';
import { isAppInputActive } from '../hooks/inputGate';
import { soundEngine } from '../services/sound/soundEngine';

interface QuickAccessMenuProps {
  isOpen: boolean;
  onClose: () => void;
  hardware: HardwareState;
  onSetTdpProfile: (profile: TdpProfile) => void;
  onSetTdpWatts: (watts: number) => void;
  onSetRefreshRate: (hz: 60 | 120) => void;
  onSetVolume: (vol: number) => void;
  onSetBrightness: (bright: number) => void;
  onToggleFullscreen: () => void;
  isFullscreen: boolean;
  onSwitchToDesktop?: () => void;
  onSystemPower?: (action: 'sleep' | 'restart' | 'shutdown') => void;
}

export const QuickAccessMenu: React.FC<QuickAccessMenuProps> = ({
  isOpen,
  onClose,
  hardware,
  onSetTdpProfile,
  onSetTdpWatts,
  onSetRefreshRate,
  onSetVolume,
  onSetBrightness,
  onToggleFullscreen,
  isFullscreen,
  onSwitchToDesktop,
  onSystemPower,
}) => {
  const supportsTdp = hardware.supportsTdp !== false && (hardware.isHandheld || hardware.deviceKind === 'handheld');
  const supportsBrightness = hardware.supportsBrightness !== false && hardware.deviceKind !== 'desktop';

  // Build active navigation rows dynamically
  // Row IDs: 'tdpMode', 'tdpWatts', 'refresh', 'brightness', 'volume', 'power', 'fullscreen'
  const activeRows: string[] = [];
  if (supportsTdp) {
    activeRows.push('tdpMode');
    activeRows.push('tdpWatts');
  }
  activeRows.push('refresh');
  if (supportsBrightness) {
    activeRows.push('brightness');
  }
  activeRows.push('volume');
  if (onSwitchToDesktop || onSystemPower) {
    activeRows.push('power');
  }
  activeRows.push('fullscreen');

  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [powerColIndex, setPowerColIndex] = useState<number>(0);
  const focusedIndexRef = React.useRef(0);
  const powerColIndexRef = React.useRef(0);
  const hardwareRef = React.useRef(hardware);
  const activeRowsRef = React.useRef(activeRows);
  activeRowsRef.current = activeRows;

  const actionsRef = React.useRef({
    onSetTdpProfile,
    onSetTdpWatts,
    onSetRefreshRate,
    onSetVolume,
    onSetBrightness,
    onToggleFullscreen,
    onSwitchToDesktop,
    onSystemPower,
    onClose,
  });

  useEffect(() => {
    focusedIndexRef.current = focusedIndex;
  }, [focusedIndex]);

  useEffect(() => {
    powerColIndexRef.current = powerColIndex;
  }, [powerColIndex]);

  useEffect(() => {
    hardwareRef.current = hardware;
  }, [hardware]);

  useEffect(() => {
    actionsRef.current = {
      onSetTdpProfile,
      onSetTdpWatts,
      onSetRefreshRate,
      onSetVolume,
      onSetBrightness,
      onToggleFullscreen,
      onSwitchToDesktop,
      onSystemPower,
      onClose,
    };
  }, [onSetTdpProfile, onSetTdpWatts, onSetRefreshRate, onSetVolume, onSetBrightness, onToggleFullscreen, onSwitchToDesktop, onSystemPower, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setFocusedIndex(0);
      setPowerColIndex(0);
      focusedIndexRef.current = 0;
      powerColIndexRef.current = 0;
      return;
    }
    const currentRowName = activeRows[focusedIndex] || activeRows[0];
    const el = document.querySelector(`[data-qam-row="${currentRowName}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isOpen, focusedIndex, activeRows]);

  const resolveProfileIndex = (hw: HardwareState): number => {
    const profiles: TdpProfile[] = ['silent', 'performance', 'turbo', 'ultra'];
    const cur = profiles.indexOf(hw.tdpProfile as TdpProfile);
    if (cur >= 0) return cur;
    if (hw.tdpWatts <= 12) return 0;
    if (hw.tdpWatts <= 18) return 1;
    if (hw.tdpWatts <= 28) return 2;
    return 3;
  };

  const handleHorizontalNav = (dir: 'left' | 'right') => {
    const rows = activeRowsRef.current;
    const currentRowName = rows[focusedIndexRef.current] || rows[0];
    const hw = hardwareRef.current;
    const actions = actionsRef.current;
    const profiles: TdpProfile[] = ['silent', 'performance', 'turbo', 'ultra'];
    soundEngine.playNavMove();

    const minW = hw.minTdp || 7;
    const maxW = hw.maxTdp || 35;

    if (currentRowName === 'tdpMode') {
      const cur = resolveProfileIndex(hw);
      const next = dir === 'left' ? Math.max(0, cur - 1) : Math.min(3, cur + 1);
      actions.onSetTdpProfile(profiles[next]);
    } else if (currentRowName === 'tdpWatts') {
      const delta = dir === 'left' ? -1 : 1;
      actions.onSetTdpWatts(Math.max(minW, Math.min(maxW, hw.tdpWatts + delta)));
    } else if (currentRowName === 'refresh') {
      const targetHz = dir === 'left' ? 60 : 120;
      actions.onSetRefreshRate(targetHz);
    } else if (currentRowName === 'brightness') {
      const delta = dir === 'left' ? -5 : 5;
      actions.onSetBrightness(Math.max(5, Math.min(100, hw.brightness + delta)));
    } else if (currentRowName === 'volume') {
      const delta = dir === 'left' ? -5 : 5;
      actions.onSetVolume(Math.max(0, Math.min(100, hw.volume + delta)));
    } else if (currentRowName === 'power') {
      const curCol = powerColIndexRef.current;
      const nextCol = dir === 'left' ? Math.max(0, curCol - 1) : Math.min(3, curCol + 1);
      powerColIndexRef.current = nextCol;
      setPowerColIndex(nextCol);
    }
  };

  const handleActionA = () => {
    const rows = activeRowsRef.current;
    const currentRowName = rows[focusedIndexRef.current] || rows[0];
    const actions = actionsRef.current;

    if (currentRowName === 'tdpMode') {
      // A cycles to the next operating mode (D-pad still steps left/right)
      soundEngine.playSelect();
      const profiles: TdpProfile[] = ['silent', 'performance', 'turbo', 'ultra'];
      const cur = resolveProfileIndex(hardwareRef.current);
      actions.onSetTdpProfile(profiles[(cur + 1) % profiles.length]);
    } else if (currentRowName === 'refresh') {
      // A toggles between the two supported rates
      soundEngine.playSelect();
      actions.onSetRefreshRate(hardwareRef.current.refreshRate >= 100 ? 60 : 120);
    } else if (currentRowName === 'power') {
      soundEngine.playSelect();
      const col = powerColIndexRef.current;
      actions.onClose();
      if (col === 0 && actions.onSystemPower) {
        actions.onSystemPower('sleep');
      } else if (col === 1 && actions.onSwitchToDesktop) {
        actions.onSwitchToDesktop();
      } else if (col === 2 && actions.onSystemPower) {
        actions.onSystemPower('restart');
      } else if (col === 3 && actions.onSystemPower) {
        actions.onSystemPower('shutdown');
      }
    } else if (currentRowName === 'fullscreen') {
      soundEngine.playSelect();
      actions.onToggleFullscreen();
    }
    // Slider rows (tdpWatts / brightness / volume) are adjusted with D-pad —
    // no hollow select chime on A.
  };

  // Keyboard Navigation Support
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const maxRows = activeRowsRef.current.length - 1;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
        soundEngine.playNavMove();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(maxRows, prev + 1));
        soundEngine.playNavMove();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleHorizontalNav('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleHorizontalNav('right');
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleActionA();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        soundEngine.playBack();
        actionsRef.current.onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Gamepad Loop
  useEffect(() => {
    if (!isOpen) return;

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
        const dUp = gp.buttons[12]?.pressed || gp.axes[1] < -0.5;
        const dDown = gp.buttons[13]?.pressed || gp.axes[1] > 0.5;
        const dLeft = gp.buttons[14]?.pressed || gp.axes[0] < -0.5;
        const dRight = gp.buttons[15]?.pressed || gp.axes[0] > 0.5;
        const bA = gp.buttons[0]?.pressed;
        const bB = gp.buttons[1]?.pressed;

        const maxRows = activeRowsRef.current.length - 1;

        if (now - lastNav > 190) {
          if (dUp) {
            setFocusedIndex((prev) => Math.max(0, prev - 1));
            soundEngine.playNavMove();
            lastNav = now;
          } else if (dDown) {
            setFocusedIndex((prev) => Math.min(maxRows, prev + 1));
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

        if (bA && !prevButtons[0]) handleActionA();
        if (bB && !prevButtons[1]) {
          soundEngine.playBack();
          actionsRef.current.onClose();
        }

        prevButtons = gp.buttons.map((b) => b.pressed);
      }

      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [isOpen]);

  if (!isOpen) return null;

  const deviceTitle = hardware.deviceName || (hardware.deviceKind === 'desktop' ? 'Desktop PC' : 'Command Center');
  const cpuLabel = hardware.cpuName || 'Processor';
  const gpuLabel = hardware.gpuName || 'Graphics';
  const isRog = hardware.deviceName?.includes('Ally') || false;

  const currentRowName = activeRows[focusedIndex] || activeRows[0];

  return (
    <div
      onClick={() => {
        soundEngine.playBack();
        onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-launch-fade select-none"
    >
      <div 
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] sm:max-w-[440px] h-full bg-[#090b10]/90 backdrop-blur-2xl border-l border-white/[0.08] flex flex-col shadow-2xl animate-slide-in-right overflow-hidden select-none"
      >
        {/* Pinned Top Header */}
        <div className="p-4 sm:p-5 pb-3.5 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="live-beacon" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-white tracking-tight truncate max-w-[200px]">
                    {deviceTitle}
                  </h2>
                  {isRog && (
                    <span className="inline-flex items-center justify-center font-semibold rounded-md select-none bg-rose-600/20 text-rose-400 border border-rose-500/30 px-1.5 py-0.5 text-[10px] leading-none">
                      ROG
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs text-white/50">
                    {supportsTdp ? 'Performance & power' : 'System controls'}
                  </span>
                  {(hardware.acpiActive || hardware.isElevated) && supportsTdp ? (
                    <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1 bg-emerald-500/10 px-1.5 py-0.5 rounded-md border border-emerald-500/20">
                      <ShieldCheck className="w-3 h-3 text-emerald-400" /> Direct ACPI
                    </span>
                  ) : null}
                </div>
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
        </div>

        {/* Scrollable Hardware Controls Body */}
        <div 
          className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 min-h-0"
          style={{ scrollbarWidth: 'none' }}
        >
          {/* Operating Mode / Power Profile Card */}
          {supportsTdp && (
            <div 
              data-qam-row="tdpMode" 
              className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
                currentRowName === 'tdpMode' 
                  ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                  : 'border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-white/80 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>Operating mode</span>
                </span>
                <span className="text-xs font-mono font-semibold text-white px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08]">
                  {hardware.tdpWatts}W
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    onSetTdpProfile('silent');
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    hardware.tdpProfile === 'silent' || hardware.tdpWatts === 10
                      ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                      : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span>Silent</span>
                  <span className="text-[10px] text-white/55 font-mono">10W</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    onSetTdpProfile('performance');
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    hardware.tdpProfile === 'performance' || hardware.tdpWatts === 15
                      ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                      : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span>Balanced</span>
                  <span className="text-[10px] text-white/55 font-mono">15W</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    onSetTdpProfile('turbo');
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    hardware.tdpProfile === 'turbo' || hardware.tdpWatts === 25
                      ? 'bg-rose-600 text-white font-semibold shadow-sm'
                      : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span>Turbo</span>
                  <span className="text-[10px] text-white/75 font-mono">25W</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    onSetTdpProfile('ultra');
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium flex flex-col items-center gap-0.5 transition-all cursor-pointer ${
                    hardware.tdpProfile === 'ultra' || hardware.tdpWatts === 30 || hardware.tdpWatts === 35
                      ? 'bg-rose-600 text-white font-semibold shadow-sm'
                      : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span>Max</span>
                  <span className="text-[10px] text-white/75 font-mono">35W</span>
                </button>
              </div>
            </div>
          )}

          {/* Custom Wattage Slider Card */}
          {supportsTdp && (
            <div 
              data-qam-row="tdpWatts" 
              className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2 ${
                currentRowName === 'tdpWatts' 
                  ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                  : 'border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/75 font-medium">APU power limit</span>
                <span className="font-mono font-semibold text-white">{hardware.tdpWatts}W</span>
              </div>
              <input
                type="range"
                min={hardware.minTdp || 7}
                max={hardware.maxTdp || 35}
                step="1"
                value={hardware.tdpWatts}
                onChange={(e) => {
                  soundEngine.playNavMove();
                  onSetTdpWatts(Number(e.target.value));
                }}
                className="w-full h-1.5 rounded-lg bg-white/[0.1] accent-rose-500 cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] text-white/55 font-mono">
                <span>{hardware.minTdp || 7}W min</span>
                <span>{hardware.maxTdp || 35}W max</span>
              </div>
            </div>
          )}

          {/* Display Refresh Rate Card */}
          <div 
            data-qam-row="refresh" 
            className={`p-3.5 rounded-2xl bg-white/[0.03] border transition-all space-y-2.5 ${
              currentRowName === 'refresh' 
                ? 'border-white/50 bg-white/[0.07] ring-2 ring-white/40' 
                : 'border-white/[0.08]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-white/80 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-white/60" />
                <span>Refresh rate</span>
              </span>
              <span className="text-xs font-mono font-semibold text-white">
                {hardware.refreshRate} Hz
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playSelect();
                  onSetRefreshRate(60);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer ${
                  hardware.refreshRate === 60
                    ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                    : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                60 Hz
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playSelect();
                  onSetRefreshRate(120);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer ${
                  hardware.refreshRate >= 100
                    ? 'bg-white/[0.14] text-white font-semibold shadow-sm border border-white/15'
                    : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                120 Hz
              </button>
            </div>
          </div>

          {/* Brightness & Volume Card */}
          <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3">
            {/* Brightness */}
            {supportsBrightness && (
              <div 
                data-qam-row="brightness" 
                className={`p-2 rounded-xl transition-all ${
                  currentRowName === 'brightness' ? 'bg-white/[0.08] ring-2 ring-white/50' : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-white/80 mb-1.5">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Sun className="w-3.5 h-3.5 text-white/55" />
                    <span>Display brightness</span>
                  </span>
                  <span className="font-mono font-semibold text-white">{hardware.brightness}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playNavMove();
                      onSetBrightness(Math.max(5, hardware.brightness - 5));
                    }}
                    className="w-6 h-6 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center text-white/75 text-xs cursor-pointer border border-white/[0.08]"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min="5"
                    max="100"
                    step="5"
                    value={hardware.brightness}
                    onChange={(e) => {
                      soundEngine.playNavMove();
                      onSetBrightness(Number(e.target.value));
                    }}
                    className="w-full h-1.5 rounded-lg bg-white/[0.1] accent-white cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playNavMove();
                      onSetBrightness(Math.min(100, hardware.brightness + 5));
                    }}
                    className="w-6 h-6 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center text-white/75 text-xs cursor-pointer border border-white/[0.08]"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Volume */}
            <div 
              data-qam-row="volume" 
              className={`p-2 rounded-xl transition-all ${
                currentRowName === 'volume' ? 'bg-white/[0.08] ring-2 ring-white/50' : ''
              }`}
            >
              <div className="flex items-center justify-between text-xs text-white/80 mb-1.5">
                <span className="flex items-center gap-1.5 font-medium">
                  <Volume2 className="w-3.5 h-3.5 text-white/55" />
                  <span>Master volume</span>
                </span>
                <span className="font-mono font-semibold text-white">{hardware.volume}%</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playNavMove();
                    onSetVolume(Math.max(0, hardware.volume - 5));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center text-white/75 text-xs cursor-pointer border border-white/[0.08]"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={hardware.volume}
                  onChange={(e) => {
                    soundEngine.playNavMove();
                    onSetVolume(Number(e.target.value));
                  }}
                  className="w-full h-1.5 rounded-lg bg-white/[0.1] accent-white cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playNavMove();
                    onSetVolume(Math.min(100, hardware.volume + 5));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center text-white/75 text-xs cursor-pointer border border-white/[0.08]"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Real-time Hardware Telemetry Card */}
          <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2.5 text-xs">
            <span className="font-medium text-white/60 text-xs block">
              Live telemetry
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-xl bg-black/35 border border-white/[0.06] flex items-center gap-2.5">
                <Thermometer className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-white/45 text-[11px] truncate" title={cpuLabel}>{cpuLabel}</div>
                  <div className="font-mono font-semibold text-white text-xs mt-0.5">{hardware.cpuTempC}°C</div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/35 border border-white/[0.06] flex items-center gap-2.5">
                <Thermometer className="w-4 h-4 text-rose-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-white/45 text-[11px] truncate" title={gpuLabel}>{gpuLabel}</div>
                  <div className="font-mono font-semibold text-white text-xs mt-0.5">{hardware.gpuTempC}°C</div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/35 border border-white/[0.06] flex items-center gap-2.5">
                {hardware.hasBattery !== false ? (
                  hardware.isCharging ? (
                    <BatteryCharging className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Battery className="w-4 h-4 text-white/65 shrink-0" />
                  )
                ) : (
                  <Plug className="w-4 h-4 text-white/65 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-white/45 text-[11px]">Power</div>
                  <div className="font-mono font-semibold text-white text-xs mt-0.5 truncate">
                    {hardware.hasBattery !== false
                      ? `${hardware.batteryPercent}% (${hardware.chargeRateWatts}W)`
                      : 'AC power'}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-black/35 border border-white/[0.06] flex items-center gap-2.5">
                <Gauge className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-white/45 text-[11px]">Fan speed</div>
                  <div className="font-mono font-semibold text-white text-xs mt-0.5">{hardware.fanSpeedRpm} RPM</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pinned Bottom Footer: Console Power Strip, Fullscreen Toggle & Gamepad Hints */}
        <div className="p-4 sm:p-5 pt-3.5 border-t border-white/[0.08] bg-[#090b10]/95 backdrop-blur-md shrink-0 space-y-2.5">
          {(onSwitchToDesktop || onSystemPower) && (
            <div data-qam-row="power" className="grid grid-cols-4 gap-1.5">
              {onSystemPower && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setPowerColIndex(0);
                    onClose();
                    onSystemPower('sleep');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] transition-all cursor-pointer text-center ${
                    currentRowName === 'power' && powerColIndex === 0
                      ? 'ring-2 ring-white bg-white/[0.16] border-white/40 text-white font-semibold'
                      : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-white/75 hover:text-white font-medium'
                  }`}
                  title="Put system to sleep"
                >
                  Sleep
                </button>
              )}
              {onSwitchToDesktop && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setPowerColIndex(1);
                    onClose();
                    onSwitchToDesktop();
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] transition-all cursor-pointer text-center ${
                    currentRowName === 'power' && powerColIndex === 1
                      ? 'ring-2 ring-white bg-white/[0.16] border-white/40 text-white font-semibold'
                      : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-white/75 hover:text-white font-medium'
                  }`}
                  title="Exit FSE & switch to Windows Desktop"
                >
                  Desktop
                </button>
              )}
              {onSystemPower && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setPowerColIndex(2);
                    onClose();
                    onSystemPower('restart');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] transition-all cursor-pointer text-center ${
                    currentRowName === 'power' && powerColIndex === 2
                      ? 'ring-2 ring-white bg-white/[0.16] border-white/40 text-white font-semibold'
                      : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-white/75 hover:text-white font-medium'
                  }`}
                  title="Restart Windows"
                >
                  Restart
                </button>
              )}
              {onSystemPower && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setPowerColIndex(3);
                    onClose();
                    onSystemPower('shutdown');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] transition-all cursor-pointer text-center ${
                    currentRowName === 'power' && powerColIndex === 3
                      ? 'ring-2 ring-white bg-white/[0.16] border-white/40 text-white font-semibold'
                      : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-white/75 hover:text-white font-medium'
                  }`}
                  title="Shut down system"
                >
                  Shut Down
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            data-qam-row="fullscreen"
            onClick={onToggleFullscreen}
            className={`w-full console-btn-secondary justify-center text-xs py-2.5 px-3 min-h-[40px] transition-all cursor-pointer shrink-0 ${
              currentRowName === 'fullscreen' ? 'ring-2 ring-white bg-white/[0.15]' : ''
            }`}
          >
            {isFullscreen ? (
              <Monitor className="w-4 h-4 shrink-0 text-white/80" />
            ) : (
              <MonitorUp className="w-4 h-4 shrink-0 text-white/80" />
            )}
            <span className="font-medium whitespace-nowrap truncate">
              {isFullscreen ? 'Exit full screen' : 'Enter full screen'}
            </span>
          </button>

          {/* Gamepad Prompt Hint */}
          <div className="flex items-center justify-center gap-4 pt-0.5 text-[11px] text-white/45">
            <span className="flex items-center gap-1.5">
              <ControllerBadge button="DPad" size="sm" />
              <span>Adjust</span>
            </span>
            <span className="flex items-center gap-1.5">
              <ControllerBadge button="B" size="sm" />
              <span>Close</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
