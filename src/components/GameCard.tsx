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
  heroMode?: 'on' | 'compact' | 'off';
  viewMode?: 'carousel' | 'grid';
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
  heroMode = 'on',
  className = '',
}) => {
  const [coverFailed, setCoverFailed] = useState(false);

  const isSquare = shape === 'square';
  const isExpandedStage = heroMode === 'compact' || heroMode === 'off';

  // In Xbox/Switch square mode: strictly prefer dedicated squareCoverUrl; fallback gracefully if not yet assigned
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

  // Deterministic explicit width + height pairs using min(px, vh) for every size (S, M, L)
  // and shape so Flexbox never miscalculates main-axis width when switching sizes, and cards
  // are guaranteed to fit inside the carousel track with ample room for the focus ring.
  const sizeClass = className || (
    isSquare
      ? isExpandedStage
        ? size === 'S'
          ? 'w-[min(215px,31vh)] h-[min(215px,31vh)]'
          : size === 'L'
            ? 'w-[min(320px,45vh)] h-[min(320px,45vh)]'
            : 'w-[min(265px,38vh)] h-[min(265px,38vh)]'
        : size === 'S'
          ? 'w-[min(184px,24vh)] h-[min(184px,24vh)]'
          : size === 'L'
            ? 'w-[min(260px,34vh)] h-[min(260px,34vh)]'
            : 'w-[min(220px,29vh)] h-[min(220px,29vh)]'
      : isExpandedStage
        ? size === 'S'
          ? 'w-[min(148px,20.6vh)] h-[min(222px,31vh)]'
          : size === 'L'
            ? 'w-[min(214px,30vh)] h-[min(321px,45vh)]'
            : 'w-[min(180px,25.3vh)] h-[min(270px,38vh)]'
        : size === 'S'
          ? 'w-[min(134px,17vh)] h-[min(201px,25.5vh)]'
          : size === 'L'
            ? 'w-[min(180px,23vh)] h-[min(270px,34.5vh)]'
            : 'w-[min(156px,20vh)] h-[min(234px,30vh)]'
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
      className={`console-card meta-game-card ${isSquare ? 'square-tile' : ''} group ${sizeClass} shrink-0 ${aspectClass} cursor-pointer flex flex-col justify-between p-2.5 sm:p-3 select-none bg-[#0d1017] ${
        isFocused
          ? 'focused z-20'
          : isPlaying
            ? 'ring-2 ring-emerald-400/90 shadow-lg shadow-emerald-950/60 opacity-100'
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
        <div className="absolute inset-0 bg-gradient-to-b from-[#171c2b] via-[#0f131d] to-[#080a0f] flex flex-col items-center justify-center p-4 text-center">
          <div className="w-11 h-11 rounded-2xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-sky-400/70 mb-2.5 shadow-inner">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <span className="font-display text-xs sm:text-sm font-bold text-white/90 line-clamp-3 leading-snug">
            {game.title}
          </span>
        </div>
      )}

      {/* Tactile Glass Cartridge Specular Sheen (top edge inner highlight) */}
      <div
        className="absolute inset-0 pointer-events-none rounded-[inherit]"
        style={{
          background:
            'linear-gradient(165deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 22%, transparent 48%)',
        }}
      />

      {/* Clean Bottom Legibility Scrim */}
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#06070a]/95 via-[#06070a]/55 to-transparent pointer-events-none" />

      {/* Minimal Top Row: Playing indicator & Favorite badge */}
      <div className="relative z-10 flex items-center justify-between min-h-[24px]">
        <div>
          {isPlaying && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/30 backdrop-blur-md text-emerald-200 border border-emerald-400/50 flex items-center gap-1.5 shadow-md">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
              Playing
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {game.isFavorite && (
            <div className="w-6 h-6 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center justify-center shrink-0 shadow-md">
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

