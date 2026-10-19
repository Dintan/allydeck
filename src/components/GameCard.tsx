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
  viewMode = 'carousel',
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
  // and shape. Reserves 100px of vertical room in the carousel track for the floating
  // title header above the card and the Play/Details/Favorite bar below the card so
  // nothing ever clips in S, M, or L across Full, Compact, or Off hero modes.
  const sizeClass = className || (
    isSquare
      ? isExpandedStage
        ? size === 'S'
          ? 'w-[min(190px,25vh)] h-[min(190px,25vh)]'
          : size === 'L'
            ? 'w-[min(275px,36vh)] h-[min(275px,36vh)]'
            : 'w-[min(230px,30vh)] h-[min(230px,30vh)]'
        : size === 'S'
          ? 'w-[min(158px,19.5vh)] h-[min(158px,19.5vh)]'
          : size === 'L'
            ? 'w-[min(220px,27vh)] h-[min(220px,27vh)]'
            : 'w-[min(188px,23vh)] h-[min(188px,23vh)]'
      : isExpandedStage
        ? size === 'S'
          ? 'w-[min(130px,16.6vh)] h-[min(195px,25vh)]'
          : size === 'L'
            ? 'w-[min(184px,24vh)] h-[min(276px,36vh)]'
            : 'w-[min(156px,20vh)] h-[min(234px,30vh)]'
        : size === 'S'
          ? 'w-[min(110px,13vh)] h-[min(165px,19.5vh)]'
          : size === 'L'
            ? 'w-[min(148px,18vh)] h-[min(222px,27vh)]'
            : 'w-[min(128px,15.3vh)] h-[min(192px,23vh)]'
  );

  const displayImage = (!coverFailed && preferredImage) ? preferredImage : undefined;

  const handleCardClick = () => {
    if (isFocused && onOpenDetails) {
      onOpenDetails();
    } else {
      onSelect();
    }
  };

  // In Carousel view, the Title + Source floats above the card and Play/Details/Favorite
  // floats below the card, so the cover art itself stays 100% clean and unobstructed.
  const showInternalBottomCaption = viewMode === 'grid';

  return (
    <div
      onClick={handleCardClick}
      onDoubleClick={onLaunch}
      className={`console-card meta-game-card group ${sizeClass} shrink-0 ${aspectClass} cursor-pointer flex flex-col justify-between p-2.5 sm:p-3 select-none bg-[#0c0e14] rounded-xl ${
        isFocused
          ? 'focused z-20'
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
          <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-rose-500/70 mb-2.5">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <span className="font-display text-xs font-semibold text-white/85 line-clamp-3 leading-snug">
            {game.title}
          </span>
        </div>
      )}

      {/* Bottom Legibility Scrim only in Multi-Row Grid view */}
      {showInternalBottomCaption && (
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#08090c]/95 via-[#08090c]/60 to-transparent pointer-events-none" />
      )}

      {/* Minimal Top Row: Playing indicator & Favorite badge unified with HeroBanner */}
      <div className="relative z-10 flex items-center justify-between min-h-[24px]">
        <div>
          {isPlaying && (
            <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-emerald-500/20 backdrop-blur-md text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5 shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Playing
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {game.isFavorite && (
            <div className="w-6 h-6 rounded-lg bg-rose-500/20 backdrop-blur-md border border-rose-500/40 flex items-center justify-center shrink-0 shadow-sm">
              <Heart className="w-3 h-3 fill-rose-500 text-rose-500" />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Information & Quick Play Trigger (shown inside card in Grid mode) */}
      {showInternalBottomCaption ? (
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
            className={`w-7 h-7 rounded-lg bg-[#e11d48] hover:bg-[#f43f5e] border border-white/20 text-white flex items-center justify-center shadow-[0_4px_12px_rgba(225,29,72,0.35)] transition-all shrink-0 cursor-pointer ${
              isFocused ? 'opacity-100 scale-100' : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100'
            }`}
          >
            <Play className="w-3 h-3 fill-current ml-0.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
};

