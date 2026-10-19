import React from 'react';
import { Game, LayoutSettings } from '../types';
import { GameCard } from './GameCard';
import { getStorageBadge } from '../utils/storageBadge';
import { Search, Plus, Play, SlidersHorizontal, Heart, HardDrive, Star } from 'lucide-react';
import { soundEngine } from '../services/sound/soundEngine';

interface GameGridProps {
  games: Game[];
  focusedIndex: number;
  onSelectIndex: (index: number) => void;
  onLaunchGame: (game: Game) => void;
  onOpenDetails?: (game: Game) => void;
  onToggleFavorite?: (gameId: string) => void;
  onOpenSearch: () => void;
  onAddGame?: () => void;
  layout?: LayoutSettings;
  playingGameId?: string;
}

const SOURCE_LABELS: Record<string, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  xbox: 'Game Pass',
  gog: 'GOG',
  emulator: 'Emulation',
  sideload: 'Local',
};

export const GameGrid: React.FC<GameGridProps> = React.memo(({
  games,
  focusedIndex,
  onSelectIndex,
  onLaunchGame,
  onOpenDetails,
  onToggleFavorite,
  onOpenSearch,
  onAddGame,
  layout,
  playingGameId,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const activeCardRef = React.useRef<HTMLDivElement>(null);

  const mode = layout?.mode || 'carousel';
  const cardSize = layout?.cardSize || 'M';
  const cardShape = layout?.cardShape || 'vertical';
  const heroMode = layout?.heroMode || 'on';
  const isSquare = cardShape === 'square';
  const columnsAuto = layout?.columnsAuto ?? true;
  const manualCols = layout?.manualColumns || 5;

  React.useEffect(() => {
    if (activeCardRef.current) {
      activeCardRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: mode === 'carousel' ? 'center' : 'nearest',
        block: 'nearest',
      });
    }
  }, [focusedIndex, mode]);

  const handleCarouselWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (mode !== 'carousel' || !containerRef.current) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      containerRef.current.scrollLeft += e.deltaY * 1.4;
    }
  };

  if (games.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center space-y-3 text-center py-8">
        <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-white/40">
          <Search className="w-4 h-4" />
        </div>
        <div>
          <h3 className="font-display text-sm font-semibold text-white/90">No matching games</h3>
          <p className="text-xs text-white/55 max-w-xs mt-0.5">
            Adjust your filter or add a local executable directly to your library.
          </p>
        </div>
        <div className="flex items-center gap-2 mt-1">
          <button
            onClick={onOpenSearch}
            className="console-btn-secondary text-xs py-1.5 px-3.5 cursor-pointer"
          >
            Search library
          </button>
          {onAddGame && (
            <button
              onClick={onAddGame}
              className="console-btn-primary text-xs py-1.5 px-3.5 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add executable</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {mode === 'carousel' ? (
        /* Horizontal Carousel Track: each item reserves pt-[54px] and pb-[50px] for the
           absolute-positioned floating Title Header above and Play/Details/Favorite Dock below,
           guaranteeing zero clipping on the card/outline and zero width distortion on S/M/L! */
        <div
          ref={containerRef}
          onWheel={handleCarouselWheel}
          className="flex items-center gap-4 sm:gap-5 overflow-x-auto py-2 px-6 sm:px-10 scroll-smooth flex-1 min-h-0"
          style={{ scrollbarWidth: 'none' }}
        >
          {games.map((game, index) => {
            const isFocused = index === focusedIndex;
            const isPlaying = game.id === playingGameId;
            const storageBadge = isFocused ? getStorageBadge(game) : null;

            return (
              <div
                key={game.id}
                ref={isFocused ? activeCardRef : null}
                className="shrink-0 relative flex items-center justify-center pt-[54px] pb-[50px]"
              >
                {/* Floating Title & Source Header Above Focused Card (absolute so it never distorts S/M/L card spacing) */}
                {isFocused && (
                  <div
                    className="
                      absolute top-1 left-1/2 -translate-x-1/2
                      w-[max(100%,220px)] max-w-[310px]
                      flex flex-col gap-1 px-2.5 py-1.5
                      rounded-xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.09]
                      shadow-[0_8px_24px_rgba(0,0,0,0.75)]
                      z-30 pointer-events-none animate-hero-content
                    "
                  >
                    <div className="flex items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-[1px] rounded bg-white/[0.09] text-white/90 font-medium border border-white/[0.08] shrink-0">
                          {game.emulatorName || SOURCE_LABELS[game.source] || game.source}
                        </span>
                        {storageBadge && (
                          <span className="inline-flex items-center gap-0.5 font-mono text-white/60 bg-black/45 px-1.5 py-[1px] rounded border border-white/[0.07] shrink-0">
                            <HardDrive className="w-2.5 h-2.5 text-white/45" />
                            {storageBadge.letter}:
                          </span>
                        )}
                      </div>
                      {game.rating ? (
                        <span className="inline-flex items-center gap-0.5 font-mono text-amber-400 font-semibold shrink-0">
                          <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                          {game.rating}%
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-1 h-3.5 rounded-full bg-[#e11d48] shadow-[0_0_8px_#e11d48] shrink-0" />
                      <h3 className="font-display text-xs sm:text-[13.5px] font-bold text-white tracking-tight truncate">
                        {game.title}
                      </h3>
                    </div>
                  </div>
                )}

                <GameCard
                  game={game}
                  isFocused={isFocused}
                  isPlaying={isPlaying}
                  size={cardSize}
                  shape={cardShape}
                  heroMode={heroMode}
                  viewMode="carousel"
                  onSelect={() => onSelectIndex(index)}
                  onLaunch={() => onLaunchGame(game)}
                  onOpenDetails={onOpenDetails ? () => onOpenDetails(game) : undefined}
                />

                {/* Unified ROG Crimson & Dark Glass Action Bar Below Focused Card */}
                {isFocused && (
                  <div
                    className="
                      absolute bottom-1 left-1/2 -translate-x-1/2
                      flex items-center gap-1.5 p-1
                      rounded-xl bg-[#0c0e14]/95 backdrop-blur-xl border border-white/[0.1]
                      shadow-[0_10px_28px_rgba(0,0,0,0.85)]
                      z-30 whitespace-nowrap animate-hero-content
                    "
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        soundEngine.playSelect();
                        onLaunchGame(game);
                      }}
                      className={`h-7 px-3 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        isPlaying
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                          : 'bg-[#e11d48] hover:bg-[#f43f5e] text-white border border-white/20 shadow-[0_2px_10px_rgba(225,29,72,0.35)]'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{isPlaying ? 'Resume' : 'Play'}</span>
                    </button>

                    {onOpenDetails && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEngine.playSelect();
                          onOpenDetails(game);
                        }}
                        className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/85 hover:text-white text-[11.5px] font-medium flex items-center gap-1.5 transition-all cursor-pointer"
                        title="Details & Artwork (X)"
                      >
                        <SlidersHorizontal className="w-3 h-3 text-white/70" />
                        <span>Details</span>
                      </button>
                    )}

                    {onToggleFavorite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEngine.playSelect();
                          onToggleFavorite(game.id);
                        }}
                        className={`h-7 w-7 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                          game.isFavorite
                            ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                            : 'bg-white/[0.05] border-white/[0.1] text-white/60 hover:text-white hover:bg-white/[0.1]'
                        }`}
                        title={game.isFavorite ? 'Remove from favorites (Y)' : 'Add to favorites (Y)'}
                      >
                        <Heart className={`w-3 h-3 ${game.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Multi-Row Adaptive Grid View */
        <div
          ref={containerRef}
          className={`grid gap-4 p-4 overflow-y-auto flex-1 min-h-0 ${
            columnsAuto
              ? isSquare
                ? cardSize === 'S'
                  ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'
                  : cardSize === 'L'
                    ? 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
                    : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6'
                : cardSize === 'S'
                  ? 'grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10'
                  : cardSize === 'L'
                    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                    : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7'
              : ''
          }`}
          style={{
            scrollbarWidth: 'none',
            ...(columnsAuto ? {} : { gridTemplateColumns: `repeat(${manualCols}, minmax(0, 1fr))` }),
          }}
        >
          {games.map((game, index) => {
            const isFocused = index === focusedIndex;
            const isPlaying = game.id === playingGameId;
            return (
              <div
                key={game.id}
                ref={isFocused ? activeCardRef : null}
                className={`w-full ${isSquare ? 'aspect-square' : 'aspect-[2/3]'}`}
              >
                <GameCard
                  game={game}
                  isFocused={isFocused}
                  isPlaying={isPlaying}
                  size={cardSize}
                  shape={cardShape}
                  heroMode={heroMode}
                  viewMode="grid"
                  className="w-full h-full"
                  onSelect={() => onSelectIndex(index)}
                  onLaunch={() => onLaunchGame(game)}
                  onOpenDetails={onOpenDetails ? () => onOpenDetails(game) : undefined}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});



