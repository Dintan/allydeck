import React from 'react';
import { Game, LayoutSettings } from '../types';
import { GameCard } from './GameCard';
import { ControllerBadge } from './ControllerBadge';
import { getStorageBadge } from '../utils/storageBadge';
import { Search, Plus, Disc, HardDrive, Star } from 'lucide-react';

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
  epic: 'Epic',
  xbox: 'Game Pass',
  gog: 'GOG',
  emulator: 'Cartridge ROM',
  sideload: 'Local Card',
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
        <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-sky-400/60">
          <Search className="w-5 h-5" />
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
        /* Horizontal Switch 2 Carousel Track */
        <div
          ref={containerRef}
          onWheel={handleCarouselWheel}
          className="flex items-center gap-4 sm:gap-5 md:gap-6 overflow-x-auto py-2 px-4 sm:px-8 scroll-smooth flex-1 min-h-0"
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
                className="shrink-0 flex flex-col items-center justify-center py-1 h-full relative"
              >
                {/* Switch 2 Floating Cartridge & Title Header above Focused Square Tile */}
                {isSquare && (
                  <div
                    className={`mb-2.5 flex flex-col items-start w-full px-1 transition-all duration-200 ${
                      isFocused
                        ? 'opacity-100 translate-y-0 pointer-events-auto'
                        : 'opacity-0 translate-y-1.5 pointer-events-none'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-sky-300/90 mb-0.5">
                      <Disc className="w-3 h-3 text-sky-400 shrink-0" />
                      <span className="uppercase tracking-wider font-semibold">
                        {game.emulatorName || SOURCE_LABELS[game.source] || game.source}
                      </span>
                      {storageBadge && (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-white/55 bg-white/[0.06] px-1.5 py-[1px] rounded border border-white/[0.08]">
                          <HardDrive className="w-2.5 h-2.5 text-white/45" />
                          {storageBadge.letter}:
                        </span>
                      )}
                      {game.rating ? (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-300 ml-auto">
                          <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                          {game.rating}%
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 w-full border-b border-sky-400/35 pb-1">
                      <span className="w-1 h-4 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8] shrink-0" />
                      <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-tight truncate drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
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

                {/* Switch 2 Contextual Action Pill Beneath Focused Square Tile */}
                {isSquare && (
                  <div
                    className={`mt-2.5 flex items-center justify-center gap-2.5 px-3 py-1 rounded-full bg-[#0d111a]/90 backdrop-blur-xl border border-white/[0.12] shadow-lg transition-all duration-200 ${
                      isFocused
                        ? 'opacity-100 translate-y-0 pointer-events-auto'
                        : 'opacity-0 -translate-y-1 pointer-events-none'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onLaunchGame(game)}
                      className="flex items-center gap-1 text-[11px] font-semibold text-white hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      <ControllerBadge button="A" size="sm" />
                      <span>{isPlaying ? 'Resume' : 'Start'}</span>
                    </button>
                    <span className="w-[1px] h-3 bg-white/15" />
                    {onOpenDetails && (
                      <button
                        type="button"
                        onClick={() => onOpenDetails(game)}
                        className="flex items-center gap-1 text-[11px] font-medium text-white/80 hover:text-white transition-colors cursor-pointer"
                      >
                        <ControllerBadge button="X" size="sm" />
                        <span>Options</span>
                      </button>
                    )}
                    {onToggleFavorite && (
                      <>
                        <span className="w-[1px] h-3 bg-white/15 hidden sm:block" />
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(game.id)}
                          className="hidden sm:flex items-center gap-1 text-[11px] font-medium text-white/75 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          <ControllerBadge button="Y" size="sm" />
                          <span>{game.isFavorite ? 'Pinned' : 'Pin'}</span>
                        </button>
                      </>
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
          className={`grid gap-4 p-3 overflow-y-auto flex-1 min-h-0 ${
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

