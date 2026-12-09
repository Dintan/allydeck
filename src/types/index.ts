export interface SystemDrive {
  root: string;
  driveLetter: string;
  freeGB?: number;
  usedGB?: number;
}

export type GameSource = 'steam' | 'epic' | 'xbox' | 'gog' | 'sideload' | 'emulator';

export interface HltbData {
  main: number;          // Main story hours
  extra: number;         // Main + extra hours
  completionist: number; // 100% completionist hours
  hltbId?: number;
  gameName?: string;
}

export interface Game {
  id: string;
  title: string;
  source: GameSource;
  appId?: string;
  installDir?: string;
  executablePath?: string;
  launchUri: string;
  coverUrl?: string;       // 600x900 vertical poster (Normal view)
  squareCoverUrl?: string; // 1:1 square tile box art (Xbox style view)
  heroUrl?: string;        // 1920x620 background hero
  logoUrl?: string;        // Transparent PNG logo
  iconUrl?: string;        // Game icon
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  genres?: string[];
  summary?: string;
  rating?: number;         // 0 - 100
  ratingDesc?: string;     // e.g. Metacritic, Very Positive, Overwhelmingly Positive
  playTimeMinutes: number;
  lastPlayed?: number;     // Timestamp
  isFavorite: boolean;
  isHidden: boolean;
  tags?: string[];
  emulatorName?: string;
  romPath?: string;
  hltb?: HltbData;
}

export type DeviceKind = 'handheld' | 'laptop' | 'desktop';
export type TdpProfile = 'silent' | 'performance' | 'turbo' | 'ultra' | 'custom';
export type CardSize = 'S' | 'M' | 'L';
export type CardShape = 'vertical' | 'square';
export type HeroMode = 'on' | 'compact' | 'off';
export type SortOrder = 'recent' | 'playtime' | 'alphabetical' | 'added';

export interface LayoutSettings {
  mode: 'carousel' | 'grid';
  cardShape?: CardShape; // 'vertical' (2:3 Steam poster) | 'square' (1:1 Xbox tile)
  cardSize: CardSize;
  columnsAuto: boolean;
  manualColumns: number; // 3 to 10
  heroMode: HeroMode;
  showHeader?: boolean;
  showFooter?: boolean;
}

export interface HardwareState {
  deviceName?: string;
  deviceKind?: DeviceKind;
  isHandheld?: boolean;
  cpuName?: string;
  gpuName?: string;
  hasBattery?: boolean;
  supportsTdp?: boolean;
  supportsBrightness?: boolean;
  minTdp?: number;
  maxTdp?: number;
  supportedRefreshRates?: number[];
  tdpProfile: TdpProfile;
  tdpWatts: number;
  refreshRate: number;
  volume: number;          // 0 - 100
  brightness: number;      // 0 - 100
  batteryPercent: number;  // 0 - 100
  isCharging: boolean;
  chargeRateWatts: number;
  cpuTempC: number;
  gpuTempC: number;
  fanSpeedRpm: number;
  isElevated?: boolean;
  acpiActive?: boolean;
  fseSupported?: boolean;
  fseActive?: boolean;
  fseHomeRegistered?: boolean;
  fseStartupEnabled?: boolean;
  fseCurrentHomeApp?: string;
  ubisoftVaultConfigured?: boolean;
}

export interface FseSettings {
  isFseEnabled: boolean;
  isShellModeEnabled: boolean;
  suspendLauncherOnGame: boolean;
  restoreOnExit: boolean;
  autoStartOnBoot: boolean;
  targetDisplayHz: number;
}

export interface ScannerSettings {
  steamEnabled: boolean;
  steamCustomPaths: string[];
  epicEnabled: boolean;
  xboxEnabled: boolean;
  gogEnabled: boolean;
  drivesToScan: string[];
  customFoldersToScan: string[];
  customExtensions: string[];
  scanDepth: number;
}

export interface MetadataSettings {
  steamGridDbApiKey: string;
  rawgApiKey?: string;
  igdbClientId?: string;
  igdbClientSecret?: string;
  theGamesDbApiKey?: string;
  preferredMetadataSource?: 'auto' | 'steam' | 'rawg' | 'igdb' | 'pcgamingwiki' | 'thegamesdb';
  autoFetchCovers: boolean;
  preferredCoverStyle: 'alternate' | 'blurred' | 'material' | 'white_logo';
}

export interface AppSettings {
  fse: FseSettings;
  scanner: ScannerSettings;
  metadata: MetadataSettings;
  layout: LayoutSettings;
  soundEnabled: boolean;
}
