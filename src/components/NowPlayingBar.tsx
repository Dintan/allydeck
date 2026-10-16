import React, { useEffect, useState } from 'react';
import { Game } from '../types';
import { Clock, Play, Square } from 'lucide-react';
import { formatElapsed } from '../services/processWatchdog';

interface NowPlayingBarProps {
  game: Game;
  startedAt: number;
  onResume: () => void;
  onStop: () => void;
  isFocusedOnRunningGame?: boolean;
}

export const NowPlayingBar: React.FC<NowPlayingBarProps> = ({
  game,
  startedAt,
  onResume,
  onStop,
  isFocusedOnRunningGame = false,
}) => {
  const [elapsedMs, setElapsedMs] = useState(() => Math.max(0, Date.now() - startedAt));

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  const startTimeStr = React.useMemo(() => {
    try {
      return new Date(startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return '';
    }
  }, [startedAt]);

  const bgBackdrop = game.heroUrl || game.coverUrl;

  return (
    <div className="w-full px-4 md:px-6 pt-1 pb-0.5 shrink-0 z-20">
      <div className="relative overflow-hidden rounded-xl border border-emerald-500/30 bg-[#090d10] px-3 py-1 flex items-center justify-between gap-3 shadow-xl group h-11 sm:h-12">
        {/* Ambient subtle hero background tint */}
        {bgBackdrop && (
          <div
            className="absolute inset-0 bg-cover bg-center opacity-15 filter blur-md pointer-events-none"
            style={{ backgroundImage: `url(${bgBackdrop})` }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#060a0d] via-[#090d10]/90 to-[#060a0d]/80 pointer-events-none" />

        {/* Left Side: Live Beacon + Game Poster + Title */}
        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
          {/* Cover Art Thumbnail */}
          {game.coverUrl ? (
            <div
              className="w-6 h-8 sm:w-7 sm:h-9 rounded bg-cover bg-center shrink-0 border border-white/15 shadow-md"
              style={{ backgroundImage: `url(${game.coverUrl})` }}
            />
          ) : (
            <div className="w-6 h-8 sm:w-7 sm:h-9 rounded bg-white/5 border border-white/10 shrink-0 flex items-center justify-center text-white/40 text-[8px]">
              ROM
            </div>
          )}

          <div className="space-y-0 min-w-0">
            {/* Live Indicator Strip */}
            <div className="flex items-center gap-2 leading-none">
              <span className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Now Playing
              </span>
              <span className="text-white/20 text-xs hidden xs:inline">•</span>
              <span className="text-white/50 text-[10px] hidden sm:inline truncate max-w-[140px] font-mono">
                {game.developer || game.source.toUpperCase()}
              </span>
            </div>

            {/* Game Title */}
            <h3 className="text-xs sm:text-sm font-black text-white tracking-tight truncate drop-shadow max-w-[180px] sm:max-w-xs md:max-w-md leading-tight mt-0.5">
              {game.title}
            </h3>
          </div>
        </div>

        {/* Right Side: Session Stats + Controls Group */}
        <div className="relative z-10 flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Live Session Time & Started At Pill */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.08] text-[10.5px]">
            <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
            <span className="text-white/50 hidden md:inline">Session:</span>
            <span className="font-mono font-bold text-emerald-300">{formatElapsed(elapsedMs)}</span>
            {startTimeStr && (
              <>
                <span className="text-white/20 hidden md:inline">•</span>
                <span className="text-white/40 text-[10px] hidden md:inline">Started {startTimeStr}</span>
              </>
            )}
          </div>

          {/* Resume Button: ONLY shown if user is NOT already focused on this game */}
          {!isFocusedOnRunningGame && (
            <button
              onClick={onResume}
              className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
              title={`Resume ${game.title}`}
            >
              <Play className="w-3 h-3 fill-white" />
              <span className="hidden sm:inline">Resume</span>
            </button>
          )}

          {/* Stop / End Session Button */}
          <button
            onClick={onStop}
            className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 active:scale-95 text-red-400 hover:text-red-300 border border-red-500/30 text-xs flex items-center gap-1.5 transition-all cursor-pointer"
            title="Stop game process"
          >
            <Square className="w-2.5 h-2.5 fill-red-400" />
            <span className="font-semibold text-[11px]">Stop</span>
          </button>
        </div>
      </div>
    </div>
  );
};
