import React from 'react';
import { Game, LayoutSettings } from '../types';
import { GameCard } from './GameCard';
import { Search, Plus } from 'lucide-react';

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

export const GameGrid: React.FC<GameGridProps> = React.memo(({
  games,
  focusedIndex,
  onSelectIndex,
  onLaunchGame,
  onOpenDetails,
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
    <div className="flex-1 min-h-0 flex flex-col overflow-visible">
      {mode === 'carousel' ? (
        /* Horizontal Carousel Track with ample vertical clearance so focus rings & lift never clip */
        <div
          ref={containerRef}
          onWheel={handleCarouselWheel}
          className="flex items-center gap-4 sm:gap-5 overflow-x-auto overflow-y-visible py-5 px-4 sm:px-6 scroll-smooth flex-1 min-h-0"
          style={{ scrollbarWidth: 'none' }}
        >
          {games.map((game, index) => {
            const isFocused = index === focusedIndex;
            const isPlaying = game.id === playingGameId;

            return (
              <div
                key={game.id}
                ref={isFocused ? activeCardRef : null}
                className="shrink-0 flex items-center justify-center"
              >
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


