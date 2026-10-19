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

  // Switch 2 scale hierarchy: when Hero is Compact or Off, square tiles scale up dramatically
  // to command the primary console stage.
  const sizeClass = className || (
    isSquare
      ? isExpandedStage
        ? size === 'S'
          ? 'h-[195px] sm:h-[220px] md:h-[245px] max-h-[calc(100%-52px)] aspect-square w-auto'
          : size === 'L'
            ? 'h-[270px] sm:h-[315px] md:h-[355px] max-h-[calc(100%-52px)] aspect-square w-auto'
            : 'h-[235px] sm:h-[270px] md:h-[300px] max-h-[calc(100%-52px)] aspect-square w-auto'
        : size === 'S'
          ? 'h-[170px] sm:h-[188px] md:h-[202px] max-h-[calc(100%-44px)] aspect-square w-auto'
          : size === 'L'
            ? 'h-[230px] sm:h-[258px] md:h-[282px] max-h-[calc(100%-44px)] aspect-square w-auto'
            : 'h-[200px] sm:h-[224px] md:h-[244px] max-h-[calc(100%-44px)] aspect-square w-auto'
      : isExpandedStage
        ? size === 'S'
          ? 'h-[205px] sm:h-[230px] md:h-[250px] max-h-[calc(100%-24px)] aspect-[2/3] w-auto'
          : size === 'L'
            ? 'h-[275px] sm:h-[315px] md:h-[350px] max-h-[calc(100%-24px)] aspect-[2/3] w-auto'
            : 'h-[240px] sm:h-[272px] md:h-[300px] max-h-[calc(100%-24px)] aspect-[2/3] w-auto'
        : size === 'S'
          ? 'h-[184px] sm:h-[202px] md:h-[216px] max-h-[calc(100%-16px)] aspect-[2/3] w-auto'
          : size === 'L'
            ? 'h-[244px] sm:h-[268px] md:h-[288px] max-h-[calc(100%-16px)] aspect-[2/3] w-auto'
            : 'h-[214px] sm:h-[236px] md:h-[252px] max-h-[calc(100%-16px)] aspect-[2/3] w-auto'
  );

  const displayImage = (!coverFailed && preferredImage) ? preferredImage : undefined;

  const handleCardClick = () => {
    if (isFocused && onOpenDetails) {
      onOpenDetails();
    } else {
      onSelect();
    }
  };

  // Switch 2 Pure Artwork Mode: in Square carousel mode, keep the artwork 100% unobstructed
  // (title & cartridge badge float above/below the focused tile in GameGrid).
  // In grid mode or vertical poster mode, show a sleek minimal bottom bar on hover/focus.
  const showInternalBottomCaption = !isSquare || viewMode === 'grid';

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

      {/* Bottom Legibility Scrim: only when showing internal caption, or very subtle on hover */}
      {showInternalBottomCaption ? (
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#06070a]/95 via-[#06070a]/55 to-transparent pointer-events-none" />
      ) : (
        <div className="absolute inset-x-0 bottom-0 h-1/4 bg-gradient-to-t from-black/45 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
      )}

      {/* Minimal Top Row: Playing indicator & Favorite badge */}
      <div className="relative z-10 flex items-center justify-between min-h-[24px]">
        <div>
          {isPlaying && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/30 backdrop-blur-md text-emerald-200 border border-emerald-400/50 flex items-center gap-1.5 shadow-md">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
              Running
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
            className={`w-7 h-7 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center shadow-lg transition-all shrink-0 cursor-pointer ${
              isFocused ? 'opacity-100 scale-100' : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        </div>
      ) : (
        /* Pure Switch 2 Square Tile Bottom Corner: unobtrusive quick-launch button on hover/focus */
        <div className="relative z-10 flex items-end justify-end">
          <button
            onClick={(e) => {
              e.stopPropagation();
              soundEngine.playSelect();
              onSelect();
              onLaunch();
            }}
            title={`Launch ${game.title}`}
            className={`w-8 h-8 rounded-full bg-sky-400 hover:bg-sky-300 text-slate-950 flex items-center justify-center shadow-xl border border-white/40 transition-all shrink-0 cursor-pointer ${
              isFocused ? 'opacity-100 scale-100' : 'opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        </div>
      )}
    </div>
  );
};

