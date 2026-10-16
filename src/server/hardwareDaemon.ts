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
  };

  private isReady: boolean = false;
  private isStarted: boolean = false;

  constructor() {
    // Only auto-start if not in build mode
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
        // If candidate is inside an asar archive, extract to temp so PowerShell can run it directly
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
            continue;
          }

          if (trimmed.startsWith('TELEMETRY:')) {
            try {
              const json = trimmed.substring('TELEMETRY:'.length);
              const data = JSON.parse(json);
              this.currentTelemetry = { ...this.currentTelemetry, ...data };
            } catch {}
          }
          if (trimmed.startsWith('DIR_ACTIVE:')) {
            const isActive = trimmed.substring('DIR_ACTIVE:'.length).trim().toUpperCase() === 'TRUE';
            const resolveNext = this.dirActiveResolvers.shift();
            if (resolveNext) resolveNext(isActive);
          }
        }
      });

      this.process.on('exit', () => {
        this.isReady = false;
        // Drain any pending resolvers on process exit
        while (this.dirActiveResolvers.length > 0) {
          const r = this.dirActiveResolvers.shift();
          if (r) r(false);
        }
        setTimeout(() => this.startDaemon(), 2000);
      });

      // Fast active telemetry and power lock watchdog (every 1.5s)
      setInterval(() => {
        if (this.isReady) {
          this.pollTelemetry();
        }
      }, 1500);

    } catch (e) {
      console.error('Failed to spawn hardware daemon', e);
    }
  }

  private dirActiveResolvers: Array<(active: boolean) => void> = [];

  public isDirectoryActive(dir: string): Promise<boolean> {
    if (!this.isReady || !this.process || this.process.killed) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      this.dirActiveResolvers.push(resolve);
      this.sendCommand(`CHECK_DIR ${dir}`);
      // Safety timeout: resolve false if worker takes > 2500ms
      setTimeout(() => {
        const idx = this.dirActiveResolvers.indexOf(resolve);
        if (idx >= 0) {
          this.dirActiveResolvers.splice(idx, 1);
          resolve(false);
        }
      }, 2500);
    });
  }

  private sendCommand(cmd: string): void {
    if (this.process && this.process.stdin && !this.process.killed) {
      this.process.stdin.write(`${cmd}\n`);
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
