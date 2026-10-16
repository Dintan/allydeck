import React from 'react';
import { Game } from '../types';
import { Play } from 'lucide-react';

interface LaunchOverlayProps {
  game: Game | null;
  statusText?: string;
}

export const LaunchOverlay: React.FC<LaunchOverlayProps> = ({
  game,
  statusText = 'Preparing…',
}) => {
  if (!game) return null;

  const backdrop = game.heroUrl || game.coverUrl;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#08090d] animate-launch-fade select-none pointer-events-auto">
      <div
        className="absolute inset-0 bg-cover bg-center animate-launch-zoom opacity-40"
        style={{
          backgroundImage: backdrop ? `url(${backdrop})` : undefined,
          backgroundColor: '#08090d',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#08090d]/80 to-[#08090d]/60" />

      <div className="relative z-10 flex flex-col items-center gap-5 px-6 text-center animate-launch-rise max-w-md">
        {game.coverUrl ? (
          <div
            className="w-32 h-48 sm:w-40 sm:h-60 rounded-xl bg-cover bg-center shadow-2xl ring-1 ring-white/20"
            style={{ backgroundImage: `url(${game.coverUrl})` }}
          />
        ) : (
          <div className="w-20 h-20 rounded-2xl bg-[#e11d48] flex items-center justify-center shadow-lg shadow-[#e11d48]/30">
            <Play className="w-8 h-8 fill-white text-white ml-0.5" />
          </div>
        )}
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-[0.25em] text-white/50 font-bold">Launching Game</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight drop-shadow-md line-clamp-2">
            {game.title}
          </h2>
          <p className="text-xs text-white/50 pt-1">{statusText}</p>
        </div>
        <div className="w-48 h-1 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full w-1/3 bg-[#e11d48] animate-launch-indeterminate rounded-full" />
        </div>
      </div>
    </div>
  );
};
