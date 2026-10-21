import React, { useEffect, useState } from 'react';
import { Game } from '../types';
import { Heart, Star, Clock, HardDrive, Play, SlidersHorizontal, Square } from 'lucide-react';
import { getStorageBadge } from '../utils/storageBadge';
import { formatElapsed } from '../services/processWatchdog';

interface HeroBannerProps {
  game: Game | null;
  onLaunch: (game: Game) => void;
  onOpenDetails: (game: Game) => void;
  onToggleFavorite: (gameId: string) => void;
  heroMode?: 'on' | 'compact' | 'off';
  playingGameId?: string;
  onResume?: () => void;
  onStop?: () => void;
  sessionStartedAt?: number;
}

export const HeroBanner: React.FC<HeroBannerProps> = React.memo(({
  game,
  onLaunch,
  onOpenDetails,
  onToggleFavorite,
  heroMode = 'on',
  playingGameId,
  onResume,
  onStop,
  sessionStartedAt,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [isClickingPlay, setIsClickingPlay] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(() => (sessionStartedAt ? Math.max(0, Date.now() - sessionStartedAt) : 0));

  const isPlayingThis = Boolean(playingGameId && game?.id && game.id === playingGameId);
  const isPlayingActive = Boolean(playingGameId);

  useEffect(() => {
    setLogoFailed(false);
    setHeroFailed(false);
  }, [game?.id, game?.logoUrl, game?.heroUrl]);

  useEffect(() => {
    if (!isPlayingThis || !sessionStartedAt) return;
    setElapsedMs(Math.max(0, Date.now() - sessionStartedAt));
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - sessionStartedAt));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlayingThis, sessionStartedAt]);

  if (heroMode === 'off') {
    return null;
  }

  if (!game) {
    return (
      <div className={`${heroMode === 'compact' || isPlayingActive ? 'h-24 sm:h-28' : 'h-36 sm:h-44'} w-full rounded-2xl bg-[#0c0e14] border border-white/[0.06] flex flex-col items-center justify-center text-white/40 space-y-1 shrink-0`}>
        <span className="text-xs font-medium text-white/65">No game selected</span>
        <span className="text-[11px] text-white/45">Choose a title from your library below</span>
      </div>
    );
  }

  const hours = Math.floor(game.playTimeMinutes / 60);
  const minutes = game.playTimeMinutes % 60;
  const timeFormatted = game.playTimeMinutes > 0
    ? (hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`)
    : 'Unplayed';
  const bgImage = (!heroFailed && game.heroUrl) ? game.heroUrl : game.coverUrl;

  const handlePlayClick = () => {
    setIsClickingPlay(true);
    setTimeout(() => setIsClickingPlay(false), 350);
    if (isPlayingThis && onResume) {
      onResume();
    } else {
      onLaunch(game);
    }
  };

  const sourceLabels: Record<string, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    xbox: 'Game Pass',
    gog: 'GOG Galaxy',
    emulator: game.emulatorName || 'Emulation',
    sideload: 'Local',
  };

  const studioCredit = game.developer && game.developer !== 'Unknown'
    ? game.developer
    : (game.publisher && game.publisher !== 'Unknown' ? game.publisher : null);

  const summaryText = game.summary?.trim()
    || (studioCredit ? `Published by ${game.publisher || studioCredit}.` : null)
    || (game.executablePath ? `Installed locally at ${game.executablePath.split('\\').slice(-2).join('\\')}` : 'Installed and ready to launch.');

  const isCompact = heroMode === 'compact';
  const storageBadge = getStorageBadge(game);

  // Minimum height: in compact mode, a sleek single-row console HUD strip (h-[62px] sm:h-[68px]),
  // and in full mode, the spacious commanding cinematic showcase banner.
  const bannerMinHeightClass = isCompact
    ? 'min-h-[58px] sm:min-h-[64px]'
    : isPlayingActive
      ? 'min-h-[148px] sm:min-h-[160px]'
      : 'min-h-[196px] sm:min-h-[216px] md:min-h-[232px]';
  const showSynopsis = !isCompact && !isPlayingActive;

  return (
    <div className={`relative flex flex-col ${bannerMinHeightClass} w-full rounded-2xl overflow-hidden border border-white/[0.08] shadow-2xl transition-all duration-300 group bg-[#080a0f] shrink-0`}>
      {/* Preload detector for heroUrl so 404 hero URLs automatically fall back to coverUrl */}
      {game.heroUrl && !heroFailed && (
        <img
          src={game.heroUrl}
          alt=""
          className="hidden"
          onError={() => setHeroFailed(true)}
        />
      )}

      {/* Background Hero Photography */}
      {bgImage ? (
        <div
          key={bgImage}
          className="absolute inset-0 bg-cover bg-center transition-transform duration-700 ease-out group-hover:scale-[1.03] animate-hero-crossfade opacity-65"
          style={{
            backgroundImage: `url("${bgImage}")`,
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-tr from-[#080a0f] via-[#111520] to-white/[0.04] animate-hero-crossfade" />
      )}

      {/* Multi-stop Atmospheric Vignette */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#08090c] via-[#08090c]/65 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#08090c] via-[#08090c]/80 to-transparent w-full md:w-4/5" />

      {/* Content Stage */}
      {isCompact ? (
        /* Compact Mode: Sleek 1-Row Console HUD Strip */
        <div className="relative z-10 px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4 flex-1">
          {/* Left: Source Tag, Game Logo / Title, and Studio */}
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-white/[0.09] backdrop-blur-md text-white/90 font-medium text-[11px] border border-white/[0.08] shrink-0">
              {sourceLabels[game.source] || game.source}
            </span>

            {game.logoUrl && !logoFailed ? (
              <img
                key={game.logoUrl}
                src={game.logoUrl}
                alt={game.title}
                className="max-h-8 sm:max-h-9 max-w-[180px] sm:max-w-xs object-contain object-left drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] shrink-0"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <h1 className="font-display text-sm sm:text-base md:text-lg font-bold tracking-tight text-white leading-tight truncate drop-shadow-md">
                {game.title}
              </h1>
            )}

            {studioCredit && (
              <span className="hidden md:inline truncate text-white/55 font-medium text-xs border-l border-white/10 pl-3">
                {studioCredit}
              </span>
            )}
          </div>

          {/* Right: Actions & Stats */}
          <div className="flex items-center gap-2 shrink-0">
            {game.hltb?.main ? (
              <div
                className="hidden sm:flex items-center gap-1 font-mono text-xs text-sky-300 bg-sky-950/40 backdrop-blur-md px-2 py-1 rounded-md border border-sky-500/25 mr-1"
                title={`HowLongToBeat: ${game.hltb.main}h Story · ${game.hltb.extra}h Extra · ${game.hltb.completionist}h 100%`}
              >
                <Clock className="w-3 h-3 text-sky-400 shrink-0" />
                <span>{game.hltb.main}h</span>
              </div>
            ) : null}

            {game.rating ? (
              <div className="hidden sm:flex items-center gap-1 font-mono text-xs text-white/90 bg-black/40 backdrop-blur-md px-2 py-1 rounded-md border border-white/[0.06] mr-1">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                <span className="font-semibold">{game.rating}%</span>
              </div>
            ) : null}

            <button
              onClick={handlePlayClick}
              className={`h-8 px-4 text-xs flex items-center gap-2 rounded-lg font-semibold transition-all cursor-pointer ${
                isPlayingThis
                  ? 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white shadow-lg shadow-emerald-950/50'
                  : 'console-btn-primary'
              } ${isClickingPlay ? 'scale-95' : ''}`}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{isPlayingThis ? 'Resume' : 'Play'}</span>
            </button>

            <button
              onClick={() => onOpenDetails(game)}
              className="console-btn-secondary h-8 px-3 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3 text-white/70" />
              <span className="hidden sm:inline">Details</span>
            </button>

            <button
              onClick={() => onToggleFavorite(game.id)}
              className={`h-8 w-8 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                game.isFavorite
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                  : 'bg-white/[0.05] border-white/[0.1] text-white/60 hover:text-white hover:bg-white/[0.1]'
              }`}
              title={game.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Heart className={`w-3.5 h-3.5 ${game.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
          </div>
        </div>
      ) : (
        /* Full Mode: Commanding Cinematic Showcase Stage */
        <div className="relative flex-1 p-3.5 sm:p-4 md:p-5 flex flex-col justify-between gap-4 z-10">
          {/* Top Kicker Row: Source, Developer, Drive & Active Session Pill */}
          <div className="flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-white/65 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-white/[0.09] backdrop-blur-md text-white/90 font-medium text-[11px] border border-white/[0.08] shrink-0">
                {sourceLabels[game.source] || game.source}
              </span>
              {studioCredit && (
                <span className="truncate text-white/70 font-medium text-xs">
                  {studioCredit}
                </span>
              )}
              {game.releaseDate && (
                <span className="hidden sm:inline text-white/45 font-mono text-[11px] border-l border-white/15 pl-2 shrink-0">
                  {game.releaseDate}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isPlayingThis && (
                <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Running · {formatElapsed(elapsedMs)}</span>
                </div>
              )}
              {storageBadge && (
                <div
                  className="flex items-center gap-1 font-mono text-[10.5px] px-2 py-0.5 rounded-md bg-black/50 backdrop-blur-md text-white/70 border border-white/[0.08]"
                  title={storageBadge.isSd ? `External / Removable Drive (${storageBadge.letter}:)` : `Internal SSD (${storageBadge.letter}:)`}
                >
                  <HardDrive className="w-3 h-3 text-white/45 shrink-0" />
                  <span>{storageBadge.letter}:</span>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Showcase Lockup */}
          <div key={game.id} className="space-y-1.5 sm:space-y-2 animate-hero-content min-h-0 pt-1">
            {/* Transparent Game Logo or Crisp Display Title */}
            <div className="flex items-end min-h-[26px] sm:min-h-[34px] shrink-0">
              {game.logoUrl && !logoFailed ? (
                <img
                  key={game.logoUrl}
                  src={game.logoUrl}
                  alt={game.title}
                  className="max-h-7 sm:max-h-9 md:max-h-11 max-w-[200px] sm:max-w-sm md:max-w-md object-contain object-left drop-shadow-[0_6px_20px_rgba(0,0,0,0.9)]"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <h1 className="font-display text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-white leading-tight line-clamp-1 drop-shadow-md">
                  {game.title}
                </h1>
              )}
            </div>

            {/* Synopsis */}
            {showSynopsis && (
              <p className="text-xs sm:text-[12.5px] text-white/75 line-clamp-2 max-w-2xl leading-relaxed">
                {summaryText}
              </p>
            )}

            {/* Action Bar & Inline Telemetry */}
            <div className="flex items-center justify-between gap-4 pt-1 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePlayClick}
                  className={`h-9 px-5 text-xs sm:text-[13px] flex items-center gap-2 rounded-lg font-semibold transition-all cursor-pointer ${
                    isPlayingThis
                      ? 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white shadow-lg shadow-emerald-950/50'
                      : 'console-btn-primary'
                  } ${isClickingPlay ? 'scale-95' : ''}`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isPlayingThis ? 'Resume game' : 'Play'}</span>
                </button>

                {isPlayingThis && onStop && (
                  <button
                    onClick={onStop}
                    className="h-9 px-3.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
                    title="End the tracked session (the game keeps running)"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>End session</span>
                  </button>
                )}

                <button
                  onClick={() => onOpenDetails(game)}
                  className="console-btn-secondary h-9 px-3.5 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-white/70" />
                  <span>Details</span>
                </button>

                <button
                  onClick={() => onToggleFavorite(game.id)}
                  className={`h-9 w-9 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                    game.isFavorite
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                      : 'bg-white/[0.05] border-white/[0.1] text-white/60 hover:text-white hover:bg-white/[0.1]'
                  }`}
                  title={game.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                >
                  <Heart className={`w-3.5 h-3.5 ${game.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                </button>
              </div>

              {/* Right: Playtime, Rating & Genre Pills */}
              <div className="hidden sm:flex items-center gap-3 text-xs text-white/65">
                {game.genres && game.genres.length > 0 && (
                  <div className="hidden lg:flex items-center gap-1.5">
                    {game.genres.slice(0, 3).map((g) => (
                      <span
                        key={g}
                        className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.07] text-[11px] text-white/70"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5 font-mono text-xs text-white/75 bg-black/40 backdrop-blur-md px-2.5 py-1 rounded-md border border-white/[0.06]">
                  <Clock className="w-3.5 h-3.5 text-white/45 shrink-0" />
                  <span>{timeFormatted}</span>
                </div>

                {game.rating ? (
                  <div className="flex items-center gap-1 font-mono text-xs text-white/90 bg-black/40 backdrop-blur-md px-2.5 py-1 rounded-md border border-white/[0.06]">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                    <span className="font-semibold">{game.rating}%</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
