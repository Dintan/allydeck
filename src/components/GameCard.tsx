import React, { useState, useEffect } from 'react';
import { Game } from '../types';
import { Heart, Gamepad2, Play } from 'lucide-react';
import { soundEngine } from '../services/sound/soundEngine';

interface GameCardProps {
  game: Game;
  isFocused: boolean;
  isPlaying?: boolean;
  onSelect: () => void;
  onLaunch: () => void;
  onOpenDetails?: () => void;
  size?: 'S' | 'M' | 'L';
  shape?: 'vertical' | 'square';
  className?: string;
}

export const GameCard: React.FC<GameCardProps> = ({
  game,
  isFocused,
  isPlaying = false,
  onSelect,
  onLaunch,
  onOpenDetails,
  size = 'M',
  shape = 'vertical',
  className = '',
}) => {
  const [coverFailed, setCoverFailed] = useState(false);

  const isSquare = shape === 'square';
  // In Xbox square mode: strictly prefer dedicated squareCoverUrl; fallback gracefully if not yet assigned
  const preferredImage = isSquare
    ? (game.squareCoverUrl || game.coverUrl || game.heroUrl)
    : (game.coverUrl || game.heroUrl);

  useEffect(() => {
    setCoverFailed(false);
  }, [game.id, game.coverUrl, game.squareCoverUrl, shape]);

  const sourceLabels: Record<string, string> = {
    steam: 'Steam',
    epic: 'Epic',
    xbox: 'Game Pass',
    gog: 'GOG',
    emulator: game.emulatorName || 'ROM',
    sideload: 'Local',
  };

  const aspectClass = isSquare ? 'aspect-square' : 'aspect-[2/3]';

  const sizeClass = className || (
    isSquare
      ? size === 'S'
        ? 'h-[160px] sm:h-[175px] md:h-[188px] max-h-[calc(100%-8px)] aspect-square w-auto'
        : size === 'L'
          ? 'h-[210px] sm:h-[235px] md:h-[255px] max-h-[calc(100%-8px)] aspect-square w-auto'
          : 'h-[185px] sm:h-[205px] md:h-[220px] max-h-[calc(100%-8px)] aspect-square w-auto'
      : size === 'S'
        ? 'h-[180px] sm:h-[198px] md:h-[210px] max-h-[calc(100%-8px)] aspect-[2/3] w-auto'
        : size === 'L'
          ? 'h-[240px] sm:h-[262px] md:h-[280px] max-h-[calc(100%-8px)] aspect-[2/3] w-auto'
          : 'h-[210px] sm:h-[230px] md:h-[244px] max-h-[calc(100%-8px)] aspect-[2/3] w-auto'
  );

  const displayImage = (!coverFailed && preferredImage) ? preferredImage : undefined;

  const handleCardClick = () => {
    if (isFocused && onOpenDetails) {
      onOpenDetails();
    } else {
      onSelect();
    }
  };

  return (
    <div
      onClick={handleCardClick}
      onDoubleClick={onLaunch}
      className={`console-card meta-game-card group ${sizeClass} shrink-0 ${aspectClass} cursor-pointer flex flex-col justify-between p-2.5 sm:p-3 select-none bg-[#0d1017] rounded-xl ${
        isFocused
          ? 'focused z-10'
          : isPlaying
            ? 'ring-2 ring-emerald-500/80 shadow-lg shadow-emerald-950/50 opacity-100'
            : ''
      }`}
    >
      {/* Hidden image loader to detect 404 cover URLs */}
      {preferredImage && !coverFailed && (
        <img
          src={preferredImage}
          alt=""
          className="hidden"
          onError={() => setCoverFailed(true)}
        />
      )}

      {/* Background Poster Image or Dynamic Neutral Backdrop */}
      {displayImage ? (
        <div
          key={displayImage}
          className="absolute inset-0 bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          style={{
            backgroundImage: `url("${displayImage}")`,
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-[#151925] via-[#0e121b] to-[#080a0f] flex flex-col items-center justify-center p-4 text-center">
          <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-white/40 mb-2.5">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <span className="font-display text-xs font-semibold text-white/85 line-clamp-3 leading-snug">
            {game.title}
          </span>
        </div>
      )}

      {/* Clean Bottom Legibility Scrim (leaves top 65% of box art completely unobstructed) */}
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#06070a]/95 via-[#06070a]/55 to-transparent pointer-events-none" />

      {/* Minimal Top Row: Only Playing or Favorite status */}
      <div className="relative z-10 flex items-center justify-between min-h-[24px]">
        <div>
          {isPlaying && (
            <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-emerald-500/25 backdrop-blur-md text-emerald-300 border border-emerald-400/40 flex items-center gap-1.5 shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Playing
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {game.isFavorite && (
            <div className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center shrink-0">
              <Heart className="w-3 h-3 fill-rose-500 text-rose-500" />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Information & Quick Play Trigger */}
      <div className="relative z-10 flex items-end justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 className="text-[13px] font-semibold text-white tracking-tight line-clamp-1 drop-shadow">
            {game.title}
          </h3>
          <div className="flex items-center gap-1.5 text-[11px] text-white/65">
            <span className="truncate">
              {game.developer && game.developer !== 'Unknown'
                ? game.developer
                : (sourceLabels[game.source] || game.source)}
            </span>
            {game.rating ? (
              <span className="font-mono font-medium text-amber-400/95 shrink-0 ml-auto">
                {game.rating}%
              </span>
            ) : null}
          </div>
        </div>

        {/* Direct Play Button on Hover/Focus */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            soundEngine.playSelect();
            onSelect();
            onLaunch();
          }}
          title={`Launch ${game.title}`}
          className={`w-7 h-7 rounded-lg bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-all shrink-0 cursor-pointer ${
            isFocused ? 'opacity-100 scale-100' : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100'
          }`}
        >
          <Play className="w-3 h-3 fill-current ml-0.5" />
        </button>
      </div>
    </div>
  );
};
