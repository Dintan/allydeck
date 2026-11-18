import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';

export interface HardwareTelemetry {
  deviceName: string;
  deviceKind?: 'handheld' | 'laptop' | 'desktop';
  isHandheld?: boolean;
  supportsTdp?: boolean;
  supportsBrightness?: boolean;
  minTdp?: number;
  maxTdp?: number;
  cpuName: string;
  gpuName: string;
  hasBattery: boolean;
  batteryPercent: number;
  isCharging: boolean;
  chargeRateWatts: number;
  volume: number;
  brightness: number;
  refreshRate: number;
  cpuTempC: number;
  gpuTempC: number;
  cpuLoad: number;
  isElevated?: boolean;
  acpiActive?: boolean;
  fseSupported?: boolean;
  fseActive?: boolean;
  fseHomeRegistered?: boolean;
  fseStartupEnabled?: boolean;
  fseCurrentHomeApp?: string;
  ubisoftVaultConfigured?: boolean;
}

class HardwareDaemon {
  private process: ChildProcess | null = null;
  private currentTelemetry: HardwareTelemetry = {
    deviceName: 'Windows System',
    deviceKind: 'desktop',
    isHandheld: false,
    supportsTdp: false,
    supportsBrightness: false,
    minTdp: 7,
    maxTdp: 35,
    cpuName: 'CPU / APU',
    gpuName: 'GPU Graphics',
    hasBattery: true,
    batteryPercent: 99,
    isCharging: true,
    chargeRateWatts: 45.0,
    volume: 75,
    brightness: 80,
    refreshRate: 60,
    cpuTempC: 55,
    gpuTempC: 51,
    cpuLoad: 15,
    isElevated: false,
    acpiActive: true,
    fseSupported: false,
    fseActive: false,
    fseHomeRegistered: false,
    fseStartupEnabled: false,
    fseCurrentHomeApp: '',
  };

  private isReady: boolean = false;
  private isStarted: boolean = false;
  private pendingCommands: string[] = [];
  private allyButtonListeners: Array<(button: 'HOME' | 'QAM') => void> = [];
  private lastAllyButtonEvent: { button: 'HOME' | 'QAM'; timestamp: number } | null = null;

  constructor() {
    const isBuild = process.env.VITE_BUILD === '1' || process.argv.some(a => a.includes('build'));
    if (!isBuild) {
      this.ensureStarted();
    }
  }

  public ensureStarted(): void {
    if (this.isStarted) return;
    this.isStarted = true;
    this.startDaemon();
  }

  public onAllyButton(listener: (button: 'HOME' | 'QAM') => void): () => void {
    this.allyButtonListeners.push(listener);
    return () => {
      this.allyButtonListeners = this.allyButtonListeners.filter(l => l !== listener);
    };
  }

  public consumeAllyButtonEvent(sinceTimestamp: number = 0): { button: 'HOME' | 'QAM'; timestamp: number } | null {
    if (this.lastAllyButtonEvent && this.lastAllyButtonEvent.timestamp > sinceTimestamp) {
      return this.lastAllyButtonEvent;
    }
    return null;
  }

  private resolveWorkerScript(): string {
    const here = typeof __dirname !== 'undefined' ? __dirname : path.join(process.cwd(), 'dist-server');
    const unpacked = here.replace('app.asar', 'app.asar.unpacked');
    const candidates = [
      path.join(unpacked, 'persistentWorker.ps1'),
      path.join(here, 'persistentWorker.ps1'),
      path.join(process.cwd(), 'dist-server', 'persistentWorker.ps1'),
      path.join(process.cwd(), 'src', 'server', 'persistentWorker.ps1'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        if (candidate.includes('.asar') && !candidate.includes('.asar.unpacked')) {
          try {
            const tempScript = path.join(os.tmpdir(), 'allydeck_persistentWorker.ps1');
            fs.writeFileSync(tempScript, fs.readFileSync(candidate));
            return tempScript;
          } catch {}
        }
        return candidate;
      }
    }
    return candidates[0];
  }

  public resolveFseIdentityDir(): string {
    const here = typeof __dirname !== 'undefined' ? __dirname : path.join(process.cwd(), 'dist-server');
    const unpackedRoot = path.resolve(here, '..').replace('app.asar', 'app.asar.unpacked');
    const candidates = [
      path.join(unpackedRoot, 'fse-identity'),
      path.join(path.resolve(here, '..'), 'fse-identity'),
      path.join(process.cwd(), 'fse-identity'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return candidates[0];
  }

  private startDaemon(): void {
    const daemonScript = this.resolveWorkerScript();
    console.log(`[AllyDeck] Hardware worker: ${daemonScript}`);

    try {
      this.process = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', daemonScript], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.process.unref();

      let buffer = '';

      this.process.stdout?.on('data', (chunk) => {
        buffer += chunk.toString('utf-8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          if (trimmed === 'WORKER_READY') {
            this.isReady = true;
            this.pollTelemetry();
            while (this.pendingCommands.length > 0) {
              const queued = this.pendingCommands.shift();
              if (queued) this.sendCommand(queued);
            }
            continue;
          }

          if (trimmed.startsWith('ALLY_BUTTON:')) {
            const btn = trimmed.substring('ALLY_BUTTON:'.length).trim().toUpperCase();
            if (btn === 'HOME' || btn === 'QAM') {
              this.lastAllyButtonEvent = { button: btn, timestamp: Date.now() };
              for (const cb of this.allyButtonListeners) {
                try { cb(btn); } catch {}
              }
            }
            continue;
          }

          if (trimmed.startsWith('TELEMETRY:')) {
            try {
              const json = trimmed.substring('TELEMETRY:'.length);
              const data = JSON.parse(json);
              this.currentTelemetry = { ...this.currentTelemetry, ...data };
            } catch {}
            continue;
          }

          if (trimmed.startsWith('DIR_ACTIVE:')) {
            const isActive = trimmed.substring('DIR_ACTIVE:'.length).trim().toUpperCase() === 'TRUE';
            const resolveNext = this.dirActiveResolvers.shift();
            if (resolveNext) resolveNext(isActive);
            continue;
          }

          if (trimmed.startsWith('GAME_FOCUSED:')) {
            const focused = trimmed.substring('GAME_FOCUSED:'.length).trim().toUpperCase() === 'TRUE';
            const resolveNext = this.focusGameResolvers.shift();
            if (resolveNext) resolveNext(focused);
            continue;
          }

          if (trimmed.startsWith('GAME_KILLED:')) {
            const killed = Number(trimmed.substring('GAME_KILLED:'.length).trim()) || 0;
            const resolveNext = this.killGameResolvers.shift();
            if (resolveNext) resolveNext(killed);
            continue;
          }
        }
      });

      this.process.on('exit', () => {
        this.isReady = false;
        while (this.dirActiveResolvers.length > 0) {
          const r = this.dirActiveResolvers.shift();
          if (r) r(false);
        }
        while (this.focusGameResolvers.length > 0) {
          const r = this.focusGameResolvers.shift();
          if (r) r(false);
        }
        while (this.killGameResolvers.length > 0) {
          const r = this.killGameResolvers.shift();
          if (r) r(0);
        }
        setTimeout(() => this.startDaemon(), 2000);
      });

      setInterval(() => {
        if (this.isReady) {
          this.pollTelemetry();
        }
      }, 2000);

    } catch (e) {
      console.error('Failed to spawn hardware daemon', e);
    }
  }

  private dirActiveResolvers: Array<(active: boolean) => void> = [];
  private focusGameResolvers: Array<(focused: boolean) => void> = [];
  private killGameResolvers: Array<(killed: number) => void> = [];

  public isDirectoryActive(dir: string): Promise<boolean> {
    if (!this.isReady || !this.process || this.process.killed) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      this.dirActiveResolvers.push(resolve);
      this.sendCommand(`CHECK_DIR ${dir}`);
      setTimeout(() => {
        const idx = this.dirActiveResolvers.indexOf(resolve);
        if (idx >= 0) {
          this.dirActiveResolvers.splice(idx, 1);
          resolve(false);
        }
      }, 2500);
    });
  }

  public focusGame(pid: number = 0, dir: string = ''): Promise<boolean> {
    if (!this.isReady || !this.process || this.process.killed) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      this.focusGameResolvers.push(resolve);
      this.sendCommand(`FOCUS_GAME ${pid || 0} ${dir || ''}`);
      setTimeout(() => {
        const idx = this.focusGameResolvers.indexOf(resolve);
        if (idx >= 0) {
          this.focusGameResolvers.splice(idx, 1);
          resolve(false);
        }
      }, 2000);
    });
  }

  public killGame(pid: number = 0, dir: string = ''): Promise<number> {
    if (!this.isReady || !this.process || this.process.killed) {
      return Promise.resolve(0);
    }
    return new Promise((resolve) => {
      this.killGameResolvers.push(resolve);
      this.sendCommand(`KILL_GAME ${pid || 0} ${dir || ''}`);
      setTimeout(() => {
        const idx = this.killGameResolvers.indexOf(resolve);
        if (idx >= 0) {
          this.killGameResolvers.splice(idx, 1);
          resolve(0);
        }
      }, 3000);
    });
  }

  public sweepPopups(): void {
    this.sendCommand('SWEEP_POPUPS');
  }

  public reapplyTdp(): void {
    this.sendCommand('REAPPLY_TDP');
  }

  public setFse(enable: boolean): void {
    this.currentTelemetry.fseActive = enable;
    this.sendCommand(`SET_FSE ${enable ? '1' : '0'}`);
    setTimeout(() => this.pollTelemetry(), 600);
  }

  public systemPower(action: 'sleep' | 'restart' | 'shutdown'): void {
    this.sendCommand(`SYSTEM_POWER ${action}`);
  }

  public setUbisoftPassword(password: string): void {
    const clean = String(password || '');
    const b64 = clean ? Buffer.from(clean, 'utf8').toString('base64') : '';
    this.currentTelemetry.ubisoftVaultConfigured = Boolean(clean);
    this.sendCommand(`SET_UBI_PASS ${b64}`);
    setTimeout(() => this.pollTelemetry(), 400);
  }

  public armUbisoftAutoLogin(): void {
    this.ensureStarted();
    this.sendCommand('ARM_UBI_AUTOLOGIN');
  }

  public manageFseHome(action: 'register' | 'unregister', installDir?: string): Promise<{ success: boolean; output?: string; error?: string }> {
    return new Promise((resolve) => {
      try {
        const fseDir = this.resolveFseIdentityDir();
        const scriptPath = path.join(fseDir, 'manage-fse.ps1');
        if (!fs.existsSync(scriptPath)) {
          resolve({ success: false, error: `manage-fse.ps1 not found at ${scriptPath}` });
          return;
        }
        const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Action', action];
        if (installDir) {
          args.push('-InstallDir', installDir);
        }
        const child = spawn('powershell', args, { windowsHide: true });
        let out = '';
        let err = '';
        child.stdout?.on('data', (d) => { out += d.toString(); });
        child.stderr?.on('data', (d) => { err += d.toString(); });
        child.on('close', () => {
          this.pollTelemetry();
          const ok = out.includes('FSE_REGISTERED_OK') || out.includes('FSE_UNREGISTERED_OK');
          resolve({ success: ok, output: out.trim(), error: err.trim() || (!ok ? 'Registration did not complete' : undefined) });
        });
        child.on('error', (e) => {
          resolve({ success: false, error: e.message });
        });
      } catch (e: any) {
        resolve({ success: false, error: e.message });
      }
    });
  }

  private sendCommand(cmd: string): void {
    if (this.isReady && this.process && this.process.stdin && !this.process.killed) {
      this.process.stdin.write(`${cmd}\n`);
    } else if (!this.isReady) {
      this.ensureStarted();
      if (this.pendingCommands.length < 32) {
        this.pendingCommands.push(cmd);
      }
    }
  }

  public setVolume(volPercent: number): void {
    const clamped = Math.min(100, Math.max(0, Math.round(volPercent)));
    this.currentTelemetry.volume = clamped;
    const scalar = (clamped / 100.0).toFixed(4);
    this.sendCommand(`SET_VOL ${scalar}`);
  }

  public setBrightness(level: number): void {
    const clamped = Math.min(100, Math.max(5, Math.round(level)));
    this.currentTelemetry.brightness = clamped;
    this.sendCommand(`SET_BRIGHT ${clamped}`);
  }

  public setTdp(profile: string, watts: number): void {
    this.sendCommand(`SET_TDP ${profile} ${watts}`);
  }

  public setRefreshRate(hz: number): void {
    this.currentTelemetry.refreshRate = hz >= 100 ? 120 : 60;
    this.sendCommand(`SET_REFRESH ${hz}`);
  }

  public pollTelemetry(): void {
    this.sendCommand('GET_TELEMETRY');
  }

  public getTelemetry(): HardwareTelemetry {
    return { ...this.currentTelemetry };
  }
}

export const hardwareDaemon = new HardwareDaemon();
