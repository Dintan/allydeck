import { HardwareState, TdpProfile } from '../../types';

const STORAGE_TDP_WATTS = 'allydeck_tdp_watts';
const STORAGE_TDP_PROFILE = 'allydeck_tdp_profile';

export class HardwareService {
  private state: HardwareState = {
    tdpProfile: (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_TDP_PROFILE) as TdpProfile) || 'performance',
    tdpWatts: (typeof localStorage !== 'undefined' && Number(localStorage.getItem(STORAGE_TDP_WATTS))) || 15,
    refreshRate: 120,
    volume: 75,
    brightness: 80,
    batteryPercent: 95,
    isCharging: true,
    chargeRateWatts: 45.0,
    cpuTempC: 55,
    gpuTempC: 51,
    fanSpeedRpm: 3200,
  };

  private listeners: ((state: HardwareState) => void)[] = [];
  private allyButtonListeners: ((button: 'HOME' | 'QAM') => void)[] = [];
  private lastAllyButtonTs: number = Date.now();
  private debounceVolumeTimer?: any;
  private debounceBrightnessTimer?: any;
  private lastUserInteractTime: number = 0;
  private lastNotifiedState: HardwareState | null = null;

  constructor() {
    // Do not overwrite active Armoury Crate / firmware TDP or fan curves on startup;
    // only apply TDP when the user explicitly selects a profile or wattage.
    this.pollRealHardwareTelemetry();
  }

  public getState(): HardwareState {
    return { ...this.state };
  }

  public subscribe(listener: (state: HardwareState) => void): () => void {
    this.listeners.push(listener);
    listener(this.getState());
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(): void {
    const next = this.getState();
    // Only push to React when something actually changed. The 3s telemetry poll
    // otherwise re-renders the entire app tree every tick on idle handhelds.
    if (this.lastNotifiedState && this.shallowStateEqual(this.lastNotifiedState, next)) return;
    this.lastNotifiedState = next;
    this.listeners.forEach(l => l(next));
  }

  private shallowStateEqual(a: HardwareState, b: HardwareState): boolean {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof HardwareState)[]);
    for (const k of keys) {
      if (a[k] !== b[k]) return false;
    }
    return true;
  }

  public async fetchLiveTelemetry(): Promise<void> {
    try {
      const res = await fetch('/api/hardware/telemetry');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.telemetry) {
          const t = data.telemetry;
          if (t.deviceName) this.state.deviceName = t.deviceName;
          if (t.deviceKind) this.state.deviceKind = t.deviceKind;
          if (t.isHandheld !== undefined) this.state.isHandheld = t.isHandheld;
          if (t.supportsTdp !== undefined) this.state.supportsTdp = t.supportsTdp;
          if (t.supportsBrightness !== undefined) this.state.supportsBrightness = t.supportsBrightness;
          if (t.minTdp !== undefined) this.state.minTdp = t.minTdp;
          if (t.maxTdp !== undefined) this.state.maxTdp = t.maxTdp;
          if (t.cpuName) this.state.cpuName = t.cpuName;
          if (t.gpuName) this.state.gpuName = t.gpuName;
          if (t.hasBattery !== undefined) this.state.hasBattery = t.hasBattery;
          if (t.isElevated !== undefined) this.state.isElevated = t.isElevated;
          if (t.acpiActive !== undefined) this.state.acpiActive = t.acpiActive;
          if (t.fseSupported !== undefined) this.state.fseSupported = t.fseSupported;
          if (t.fseActive !== undefined) this.state.fseActive = t.fseActive;
          if (t.fseHomeRegistered !== undefined) this.state.fseHomeRegistered = t.fseHomeRegistered;
          if (t.fseStartupEnabled !== undefined) this.state.fseStartupEnabled = t.fseStartupEnabled;
          if (t.fseCurrentHomeApp !== undefined) this.state.fseCurrentHomeApp = t.fseCurrentHomeApp;
          if (t.ubisoftVaultConfigured !== undefined) this.state.ubisoftVaultConfigured = t.ubisoftVaultConfigured;
          this.state.batteryPercent = t.batteryPercent ?? this.state.batteryPercent;
          this.state.isCharging = t.isCharging ?? this.state.isCharging;
          this.state.chargeRateWatts = t.chargeRateWatts ?? this.state.chargeRateWatts;
          this.state.cpuTempC = t.cpuTempC ?? this.state.cpuTempC;
          this.state.gpuTempC = t.gpuTempC ?? this.state.gpuTempC;

          // Only sync volume/brightness/refresh from OS if user is not actively adjusting them
          const isUserAdjusting = Date.now() - this.lastUserInteractTime < 4000;
          if (!isUserAdjusting) {
            if (t.volume !== undefined) this.state.volume = t.volume;
            if (t.brightness !== undefined) this.state.brightness = t.brightness;
            if (t.refreshRate !== undefined && t.refreshRate > 0) this.state.refreshRate = t.refreshRate;
          }

          this.notify();
        }
      }
    } catch (e) {
      // Backend not yet reachable
    }
  }

  public setTdpProfile(profile: TdpProfile): void {
    this.lastUserInteractTime = Date.now();
    this.state.tdpProfile = profile;
    switch (profile) {
      case 'silent':
        this.state.tdpWatts = 10;
        break;
      case 'performance':
        this.state.tdpWatts = 15;
        break;
      case 'turbo':
        this.state.tdpWatts = 25;
        break;
      case 'ultra':
        this.state.tdpWatts = 30;
        break;
      case 'custom':
        break;
    }
    
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_TDP_PROFILE, this.state.tdpProfile);
      localStorage.setItem(STORAGE_TDP_WATTS, String(this.state.tdpWatts));
    }
    this.notify();

    fetch('/api/hardware/tdp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, watts: this.state.tdpWatts }),
    }).catch(() => {});
  }

  public setTdpWatts(watts: number): void {
    this.lastUserInteractTime = Date.now();
    const minW = this.state.minTdp || 7;
    const maxW = this.state.maxTdp || 35;
    this.state.tdpWatts = Math.min(maxW, Math.max(minW, Math.round(watts)));
    
    // Automatically match preset profile or switch to custom
    if (this.state.tdpWatts === 10) this.state.tdpProfile = 'silent';
    else if (this.state.tdpWatts === 15) this.state.tdpProfile = 'performance';
    else if (this.state.tdpWatts === 25) this.state.tdpProfile = 'turbo';
    else if (this.state.tdpWatts === 30 || this.state.tdpWatts === 35) this.state.tdpProfile = 'ultra';
    else this.state.tdpProfile = 'custom';

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_TDP_PROFILE, this.state.tdpProfile);
      localStorage.setItem(STORAGE_TDP_WATTS, String(this.state.tdpWatts));
    }

    this.notify();

    fetch('/api/hardware/tdp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: this.state.tdpProfile, watts: this.state.tdpWatts }),
    }).catch(() => {});
  }

  public setRefreshRate(hz: 60 | 120): void {
    this.lastUserInteractTime = Date.now();
    this.state.refreshRate = hz;
    this.notify();

    fetch('/api/hardware/refresh-rate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshRate: hz }),
    }).catch(() => {});
  }

  public setVolume(vol: number): void {
    this.lastUserInteractTime = Date.now();
    const clamped = Math.min(100, Math.max(0, Math.round(vol)));
    this.state.volume = clamped;
    this.notify();

    clearTimeout(this.debounceVolumeTimer);
    this.debounceVolumeTimer = setTimeout(() => {
      fetch('/api/hardware/volume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volume: clamped }),
      }).catch(() => {});
    }, 100);
  }

  public setBrightness(bright: number): void {
    this.lastUserInteractTime = Date.now();
    const clamped = Math.min(100, Math.max(5, Math.round(bright)));
    this.state.brightness = clamped;
    this.notify();

    clearTimeout(this.debounceBrightnessTimer);
    this.debounceBrightnessTimer = setTimeout(() => {
      fetch('/api/hardware/brightness', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brightness: clamped }),
      }).catch(() => {});
    }, 100);
  }

  public switchToDesktop(): void {
    this.state.fseActive = false;
    this.notify();
    fetch('/api/hardware/desktop', { method: 'POST' }).catch(() => {});
  }

  public async setFseMode(enable: boolean): Promise<void> {
    this.state.fseActive = enable;
    this.notify();
    await fetch('/api/system/fse-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enable }),
    }).catch(() => {});
    setTimeout(() => this.fetchLiveTelemetry(), 800);
  }

  public async registerFseHome(action: 'register' | 'unregister'): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('/api/system/fse-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      await this.fetchLiveTelemetry();
      return { success: Boolean(data?.success), error: data?.error };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  public systemPower(action: 'sleep' | 'restart' | 'shutdown'): void {
    fetch('/api/system/power', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }).catch(() => {});
  }

  public async saveUbisoftPassword(password: string): Promise<boolean> {
    try {
      this.state.ubisoftVaultConfigured = Boolean(password);
      this.notify();
      const res = await fetch('/api/hardware/ubisoft-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      await this.fetchLiveTelemetry();
      return res.ok;
    } catch {
      return false;
    }
  }

  public onAllyButton(cb: (button: 'HOME' | 'QAM') => void): () => void {
    this.allyButtonListeners.push(cb);
    return () => {
      this.allyButtonListeners = this.allyButtonListeners.filter(l => l !== cb);
    };
  }

  private async pollAllyButtons(): Promise<void> {
    try {
      const res = await fetch(`/api/hardware/ally-button?since=${this.lastAllyButtonTs}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.event && data.event.timestamp > this.lastAllyButtonTs) {
          this.lastAllyButtonTs = data.event.timestamp;
          const btn = data.event.button as 'HOME' | 'QAM';
          this.allyButtonListeners.forEach(cb => cb(btn));
        }
      }
    } catch {}
  }

  private pollRealHardwareTelemetry(): void {
    this.fetchLiveTelemetry();
    setInterval(() => {
      this.fetchLiveTelemetry();
      this.pollAllyButtons();
    }, 2000);
  }
}
