import { Game } from '../types';

export interface LaunchResult {
  success: boolean;
  pid?: number;
  error?: string;
}

export interface PlaySession {
  game: Game;
  startedAt: number;
  pid?: number;
  /** Playnite-style: watch processes under this install folder */
  installDir?: string;
  seenGameProcess: boolean;
  firstSeenAt?: number;
  activePollCount: number;
  missCount: number;
}

/** Convert session wall time into whole minutes for library storage. */
export function minutesFromSession(startedAt: number, endedAt: number = Date.now()): number {
  const ms = Math.max(0, endedAt - startedAt);
  const rounded = Math.round(ms / 60_000);
  if (rounded >= 1) return rounded;
  return ms >= 20_000 ? 1 : 0;
}

export function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Tracks an active play session.
 * Handles secondary launcher handoffs (Ubisoft Connect upc.exe, EA App, Rockstar, Steam)
 * where a stub .exe exits briefly while the secondary launcher authenticates and re-spawns the game.
 */
export class ProcessWatchdog {
  private session: PlaySession | null = null;
  private onGameExitCallback?: (game: Game, minutesPlayed: number) => void;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private ending = false;

  public async launchGame(
    game: Game,
    onExit?: (game: Game, minutesPlayed: number) => void,
  ): Promise<LaunchResult> {
    if (this.session) this.endSession();

    this.onGameExitCallback = onExit;
    this.ending = false;

    console.log(`[AllyDeck ProcessWatchdog] Launching game: ${game.title} via ${game.launchUri}`);

    try {
      const res = await fetch('/api/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          launchUri: game.launchUri,
          installDir: game.installDir,
          appId: game.appId,
        }),
      });
      if (!res.ok) {
        return { success: false, error: `Launch HTTP ${res.status}` };
      }
      const data = await res.json();
      const success = Boolean(data?.success);
      const pid = typeof data?.pid === 'number' ? data.pid : undefined;

      if (success) {
        this.session = {
          game,
          startedAt: Date.now(),
          pid,
          installDir: game.installDir,
          seenGameProcess: false,
          firstSeenAt: undefined,
          activePollCount: 0,
          missCount: 0,
        };
        this.startPolling();
      }

      return { success, pid, error: data?.error };
    } catch (err: any) {
      console.error('Failed to launch game natively:', err);
      return { success: false, error: err?.message || 'Launch failed' };
    }
  }

  public getSession(): PlaySession | null {
    return this.session;
  }

  public getActiveGame(): Game | null {
    return this.session?.game ?? null;
  }

  public isPlaying(): boolean {
    return this.session !== null;
  }

  public endSession(): number {
    if (!this.session || this.ending) return 0;
    this.ending = true;
    this.stopPolling();

    const { game, startedAt } = this.session;
    const minutes = minutesFromSession(startedAt);
    this.session = null;

    console.log(`[AllyDeck ProcessWatchdog] Session ended: ${game.title}. Playtime: ${minutes}m`);
    this.onGameExitCallback?.(game, minutes);
    this.onGameExitCallback = undefined;
    this.ending = false;
    return minutes;
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      void this.pollSession();
    }, 4000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollSession(): Promise<void> {
    if (!this.session || this.ending) return;

    const elapsedSinceLaunch = Date.now() - this.session.startedAt;
    // Allow 3 full minutes (180s) for secondary launchers (Ubisoft Connect / EA / Steam) to log in & hand off
    const inHandoffGraceWindow = elapsedSinceLaunch < 180_000;

    // 1. Prefer Playnite-style install-folder watch whenever installDir is available
    if (this.session.installDir) {
      try {
        const res = await fetch(
          `/api/process/dir-active?path=${encodeURIComponent(this.session.installDir)}`,
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.active) {
            if (!this.session.seenGameProcess) {
              this.session.firstSeenAt = Date.now();
            }
            this.session.seenGameProcess = true;
            this.session.activePollCount = (this.session.activePollCount || 0) + 1;
            this.session.missCount = 0;
            return;
          }

          if (this.session.seenGameProcess) {
            // If the process was only seen briefly (< 5 polls = < 20s) during the 3-minute launch window,
            // it was a DRM / Ubisoft Connect stub executable handing off to upc.exe — wait for the real game!
            if (inHandoffGraceWindow && this.session.activePollCount < 5) {
              this.session.seenGameProcess = false;
              this.session.missCount = 0;
              return;
            }

            this.session.missCount = (this.session.missCount || 0) + 1;
            if (this.session.missCount >= 3) {
              this.endSession();
            }
            return;
          }

          // Do NOT fall through to the initial stub PID when installDir is being watched!
          return;
        }
      } catch {
        return;
      }
    }

    // 2. Fallback PID watch ONLY for games that have no installDir
    const pid = this.session.pid;
    if (!pid) return;

    try {
      const res = await fetch(`/api/process/alive?pid=${pid}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.alive === false) {
        if (inHandoffGraceWindow && this.session.activePollCount < 5) {
          return;
        }
        this.session.missCount = (this.session.missCount || 0) + 1;
        if (this.session.missCount >= 3) {
          this.endSession();
        }
      } else {
        this.session.activePollCount = (this.session.activePollCount || 0) + 1;
        this.session.missCount = 0;
      }
    } catch {
      // ignore network error
    }
  }
}
