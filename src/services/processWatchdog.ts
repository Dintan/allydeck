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
 * Ends when: PID dies, install-folder processes exit (Playnite-style), or endSession().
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

    // Prefer Playnite-style install-folder watch for Steam / store titles
    if (this.session.installDir) {
      try {
        const res = await fetch(
          `/api/process/dir-active?path=${encodeURIComponent(this.session.installDir)}`,
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.active) {
            this.session.seenGameProcess = true;
            this.session.missCount = 0;
            return;
          }
          // Only end after we've seen the game once (Steam can take a while to start)
          if (this.session.seenGameProcess) {
            this.session.missCount = (this.session.missCount || 0) + 1;
            // Require 3 consecutive missed polls (12 seconds) before ending session
            if (this.session.missCount >= 3) {
              this.endSession();
            }
            return;
          }
          // Give Steam ~90s to spawn before giving up on auto-end
          if (Date.now() - this.session.startedAt > 90_000 && !this.session.seenGameProcess) {
            // Keep session for manual B-end / focus return; don't auto-kill
            return;
          }
        }
      } catch {
        // ignore network error
      }
    }

    const pid = this.session.pid;
    if (!pid) return;

    try {
      const res = await fetch(`/api/process/alive?pid=${pid}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.alive === false) {
        this.session.missCount = (this.session.missCount || 0) + 1;
        if (this.session.missCount >= 3) {
          this.endSession();
        }
      } else {
        this.session.missCount = 0;
      }
    } catch {
      // ignore network error
    }
  }
}
