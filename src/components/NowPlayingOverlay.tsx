import React, { useEffect, useState } from 'react';
import { Game } from '../types';
import { Clock, Play, Square, Library, SlidersHorizontal } from 'lucide-react';
import { ControllerBadge } from './ControllerBadge';
import { formatElapsed } from '../services/processWatchdog';

interface NowPlayingOverlayProps {
  game: Game;
  startedAt: number;
  onResume: () => void;
  onMinimizeToLibrary: () => void;
  onEndSession: () => void;
  onOpenDetails?: () => void;
}

export const NowPlayingOverlay: React.FC<NowPlayingOverlayProps> = ({
  game,
  startedAt,
  onResume,
  onMinimizeToLibrary,
  onEndSession,
  onOpenDetails,
}) => {
  const [elapsedMs, setElapsedMs] = useState(() => Math.max(0, Date.now() - startedAt));

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onMinimizeToLibrary();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onResume();
      } else if ((e.key === 'x' || e.key === 'X') && onOpenDetails) {
        e.preventDefault();
        onOpenDetails();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onMinimizeToLibrary, onResume, onOpenDetails]);

  const backdrop = game.heroUrl || game.coverUrl;

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center bg-[#08090d] select-none animate-launch-fade">
      <div
        className="absolute inset-0 bg-cover bg-center opacity-35"
        style={{
          backgroundImage: backdrop ? `url(${backdrop})` : undefined,
          backgroundColor: '#08090d',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#08090d]/85 to-[#08090d]/60" />

      <div className="relative z-10 flex flex-col items-center gap-5 px-6 text-center max-w-md animate-launch-rise">
        {game.coverUrl ? (
          <div
            className="w-32 h-48 sm:w-40 sm:h-60 rounded-xl bg-cover bg-center shadow-2xl ring-1 ring-white/20"
            style={{ backgroundImage: `url(${game.coverUrl})` }}
          />
        ) : null}

        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-[0.25em] text-emerald-400 font-bold flex items-center justify-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Now Playing
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight drop-shadow-md line-clamp-2">
            {game.title}
          </h2>
          <p className="mt-2 flex items-center justify-center gap-1.5 text-xl font-mono font-bold tabular-nums text-white/90">
            <Clock className="w-4 h-4 text-emerald-400/80" />
            {formatElapsed(elapsedMs)}
          </p>
          <p className="text-[11px] text-white/55">Gameplay session active</p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full mt-2">
          {/* Resume game */}
          <button
            type="button"
            onClick={onResume}
            className="console-btn-primary flex-1 w-full py-2.5 px-3 text-xs flex items-center justify-center gap-2 rounded-xl cursor-pointer"
          >
            <ControllerBadge button="A" size="sm" />
            <Play className="w-3.5 h-3.5 fill-white shrink-0" />
            <span className="font-bold">Resume</span>
          </button>

          {/* Browse library while game is running */}
          <button
            type="button"
            onClick={onMinimizeToLibrary}
            className="console-btn-secondary flex-1 w-full py-2.5 px-3 text-xs flex items-center justify-center gap-2 rounded-xl cursor-pointer"
          >
            <ControllerBadge button="B" size="sm" />
            <Library className="w-3.5 h-3.5 shrink-0" />
            <span>Library</span>
          </button>

          {/* View Details */}
          {onOpenDetails && (
            <button
              type="button"
              onClick={onOpenDetails}
              className="console-btn-secondary flex-1 w-full py-2.5 px-3 text-xs flex items-center justify-center gap-2 rounded-xl cursor-pointer"
            >
              <ControllerBadge button="X" size="sm" />
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Details</span>
            </button>
          )}
        </div>

        {/* End Game Session */}
        <button
          type="button"
          onClick={onEndSession}
          className="text-xs text-red-400/80 hover:text-red-400 flex items-center gap-1.5 pt-1 transition-colors cursor-pointer"
        >
          <Square className="w-3 h-3 fill-red-400" />
          <span>End session (game keeps running)</span>
        </button>
      </div>
    </div>
  );
};
