import React from 'react';
import { Game, LayoutSettings } from '../types';
import { GameCard } from './GameCard';
import { getStorageBadge } from '../utils/storageBadge';
import { ControllerBadge } from './ControllerBadge';
import { Search, Plus, Play, SlidersHorizontal, Heart, HardDrive, Star, Clock } from 'lucide-react';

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
  showHeader?: boolean;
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
  showHeader,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const activeCardRef = React.useRef<HTMLDivElement>(null);

  const mode = layout?.mode || 'carousel';
  const cardSize = layout?.cardSize || 'M';
  const cardShape = layout?.cardShape || 'vertical';
  const heroMode = layout?.heroMode || 'on';
  const showHeaderResolved = showHeader ?? layout?.showHeader ?? (heroMode !== 'compact');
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
        /* Horizontal Carousel Track: clean, uncluttered, perfectly centered */
        <div
          ref={containerRef}
          onWheel={handleCarouselWheel}
          className={`flex items-center gap-5 sm:gap-7 overflow-x-auto px-6 sm:px-12 scroll-smooth flex-1 min-h-0 ${
            heroMode === 'off' ? 'py-14 sm:py-16' : 'py-3 sm:py-4'
          }`}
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
                className="shrink-0 relative flex items-center justify-center select-none"
              >
                {/* Switch 2 Title Header (rendered strictly in Switch mode heroMode === 'off') */}
                {heroMode === 'off' && isFocused && (
                  <div className="absolute bottom-[calc(100%+12px)] left-1/2 -translate-x-1/2 w-max max-w-[min(380px,85vw)] flex flex-col items-center z-30 pointer-events-none animate-switch-header">
                    <div className="flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-[#0c0e14]/90 backdrop-blur-xl border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.85)] max-w-full">
                      <div className="flex items-center gap-2 text-[10.5px] text-white/70">
                        <span className="px-1.5 py-[1px] rounded bg-white/[0.09] text-white/90 font-medium border border-white/[0.08] shrink-0 uppercase tracking-wider text-[10px]">
                          {game.emulatorName || SOURCE_LABELS[game.source] || game.source}
                        </span>
                        {storageBadge && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-white/60 bg-black/40 px-1.5 py-[1px] rounded border border-white/[0.07]">
                            <HardDrive className="w-2.5 h-2.5 text-white/45" />
                            {storageBadge.letter}:
                          </span>
                        )}
                        {game.hltb?.main ? (
                          <span
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-300 bg-sky-950/50 px-1.5 py-[1px] rounded border border-sky-500/20"
                            title={`HowLongToBeat: ${game.hltb.main}h Story · ${game.hltb.extra}h Extra · ${game.hltb.completionist}h 100%`}
                          >
                            <Clock className="w-2.5 h-2.5 text-sky-400" />
                            {game.hltb.main}h
                          </span>
                        ) : null}
                        {game.rating ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-300 bg-black/40 px-1.5 py-[1px] rounded border border-white/[0.07]">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            {game.rating}%
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center justify-center gap-2 mt-1 max-w-full">
                        <span className="w-1.5 h-3.5 rounded-full bg-rose-600 shadow-[0_0_8px_rgba(225,29,72,0.8)] shrink-0" />
                        <h2 className="font-display text-sm sm:text-base md:text-lg font-bold text-white tracking-tight truncate max-w-[min(320px,75vw)] drop-shadow text-center">
                          {game.title}
                        </h2>
                      </div>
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
                  showHeader={showHeaderResolved}
                  onSelect={() => onSelectIndex(index)}
                  onLaunch={() => onLaunchGame(game)}
                  onOpenDetails={onOpenDetails ? () => onOpenDetails(game) : undefined}
                />

                {/* Switch 2 Action Dock (rendered strictly in Switch mode heroMode === 'off') */}
                {heroMode === 'off' && isFocused && (
                  <div className="absolute top-[calc(100%+12px)] left-1/2 -translate-x-1/2 w-max flex items-center gap-2 p-1.5 rounded-xl bg-[#0c0e14]/95 backdrop-blur-xl border border-white/[0.1] shadow-[0_10px_28px_rgba(0,0,0,0.85)] z-30 whitespace-nowrap animate-switch-dock pointer-events-auto">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onLaunchGame(game);
                      }}
                      className={`h-8 px-3.5 text-xs flex items-center gap-2 rounded-lg font-semibold transition-all cursor-pointer ${
                        isPlaying
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/50'
                          : 'bg-rose-600 hover:bg-rose-500 text-white shadow-md shadow-rose-950/50'
                      }`}
                    >
                      <ControllerBadge button="A" size="sm" />
                      <Play className="w-3 h-3 fill-current" />
                      <span>{isPlaying ? 'Resume' : 'Play'}</span>
                    </button>

                    {onOpenDetails && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDetails(game);
                        }}
                        className="h-8 px-3 text-xs flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] text-white/85 font-medium transition-all cursor-pointer"
                      >
                        <ControllerBadge button="X" size="sm" />
                        <SlidersHorizontal className="w-3 h-3 text-white/70" />
                        <span>Details</span>
                      </button>
                    )}

                    {onToggleFavorite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(game.id);
                        }}
                        className={`h-8 w-8 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                          game.isFavorite
                            ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                            : 'bg-white/[0.06] border-white/[0.08] text-white/60 hover:text-white hover:bg-white/[0.1]'
                        }`}
                        title={game.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                      >
                        <Heart className={`w-3.5 h-3.5 ${game.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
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
                  showHeader={showHeaderResolved}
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



