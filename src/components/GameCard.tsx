import React, { useState, useEffect } from 'react';
import { Game } from '../types';
import { Heart, Gamepad2, Play, Clock } from 'lucide-react';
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
  showHeader?: boolean;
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
  showHeader = true,
  viewMode = 'carousel',
  className = '',
}) => {
  const [coverFailed, setCoverFailed] = useState(false);

  const isSquare = shape === 'square';
  const isExpandedStage = heroMode === 'compact' || heroMode === 'off';
  const showCardInfo = viewMode === 'grid' && heroMode === 'off';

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

  // Sizing hierarchy:
  // - When Hero is OFF: cards are large and commanding, filling ~52vh of the screen in Large mode (pure Switch console feel).
  // - When Hero is COMPACT:
  //   - Without TopNav Header: cards expand into the freed 52px of height (~48vh in Large mode).
  //   - With TopNav Header: cards fill ~44vh in Large mode.
  // - When Hero is ON: cards are cleanly proportioned (~33vh in Large) below the full cinematic showcase banner.
  const sizeClass = className || (
    isSquare
      ? heroMode === 'off'
        ? size === 'S'
          ? 'w-[min(270px,34vh)] h-[min(270px,34vh)]'
          : size === 'L'
            ? 'w-[min(410px,52vh)] h-[min(410px,52vh)]'
            : 'w-[min(340px,43vh)] h-[min(340px,43vh)]'
        : isExpandedStage // compact
          ? !showHeader
            ? size === 'S'
              ? 'w-[min(235px,31vh)] h-[min(235px,31vh)]'
              : size === 'L'
                ? 'w-[min(360px,48vh)] h-[min(360px,48vh)]'
                : 'w-[min(290px,39vh)] h-[min(290px,39vh)]'
            : size === 'S'
              ? 'w-[min(220px,29vh)] h-[min(220px,29vh)]'
              : size === 'L'
                ? 'w-[min(330px,44vh)] h-[min(330px,44vh)]'
                : 'w-[min(270px,36vh)] h-[min(270px,36vh)]'
          : size === 'S' // on (full)
            ? 'w-[min(200px,26vh)] h-[min(200px,26vh)]'
            : size === 'L'
              ? 'w-[min(285px,37vh)] h-[min(285px,37vh)]'
              : 'w-[min(240px,31vh)] h-[min(240px,31vh)]'
      : heroMode === 'off'
        ? size === 'S'
          ? 'w-[min(180px,22.6vh)] h-[min(270px,34vh)]'
          : size === 'L'
            ? 'w-[min(270px,34.6vh)] h-[min(405px,52vh)]'
            : 'w-[min(226px,28.6vh)] h-[min(340px,43vh)]'
        : isExpandedStage // compact
          ? !showHeader
            ? size === 'S'
              ? 'w-[min(156px,20.6vh)] h-[min(235px,31vh)]'
              : size === 'L'
                ? 'w-[min(240px,32vh)] h-[min(360px,48vh)]'
                : 'w-[min(194px,26vh)] h-[min(290px,39vh)]'
            : size === 'S'
              ? 'w-[min(146px,19.3vh)] h-[min(220px,29vh)]'
              : size === 'L'
                ? 'w-[min(220px,29.3vh)] h-[min(330px,44vh)]'
                : 'w-[min(180px,24vh)] h-[min(270px,36vh)]'
          : size === 'S' // on (full)
            ? 'w-[min(134px,17.3vh)] h-[min(200px,26vh)]'
            : size === 'L'
              ? 'w-[min(190px,24.6vh)] h-[min(285px,37vh)]'
              : 'w-[min(160px,20.6vh)] h-[min(240px,31vh)]'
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

      {/* Clean Bottom Legibility Scrim (only when card info is shown) */}
      {showCardInfo && (
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#08090c]/95 via-[#08090c]/60 to-transparent pointer-events-none" />
      )}

      {/* Minimal Top Row: Playing indicator & Favorite badge */}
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

      {/* Bottom Information & Quick Play Trigger (only displayed in grid mode hero off) */}
      {showCardInfo && (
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
              {game.hltb?.main ? (
                <span
                  className="font-mono text-[10px] text-sky-300 bg-sky-950/60 px-1 py-[0.5px] rounded border border-sky-500/20 shrink-0 ml-auto flex items-center gap-0.5"
                  title={`HowLongToBeat: ${game.hltb.main}h Story · ${game.hltb.extra}h Extra · ${game.hltb.completionist}h 100%`}
                >
                  <Clock className="w-2.5 h-2.5 text-sky-400" />
                  {game.hltb.main}h
                </span>
              ) : null}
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
      )}
    </div>
  );
};

