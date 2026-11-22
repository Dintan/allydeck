# AllyDeck

**Console-grade Windows Full Screen Experience (FSE) handheld gaming launcher for ASUS ROG Ally & Windows handheld PCs.**

AllyDeck brings a controller-first, SteamOS-inspired console frontend to Windows 11 handhelds—combining multi-store game discovery, native hardware & TDP controls, Windows 11 FSE Home Shell registration, and zero-flash game handoff in a single lightweight Electron + React application.

---

## Features

### Unified Multi-Store Game Library
- **Automatic Store Scanning:** Discovers installed titles across **Steam**, **Epic Games**, **GOG Galaxy**, **Xbox / PC Game Pass**, **Ubisoft Connect**, **sideloaded executables**, and **emulators**.
- **Rich Metadata & Artwork:** Integrates with **SteamGridDB** (grids, heroes, logos, icons) and **HowLongToBeat** completion times, with storage badges and customizable metadata.
- **Process Watchdog & Playtime Tracking:** Tracks active game sessions even through secondary launchers (e.g., Steam → Ubisoft Connect), maintaining accurate playtime and clean return-to-launcher behavior.

### Controller-First Console UI
- **Full Gamepad Navigation:** Native XInput controller navigation across the library grid, hero banner, game detail modal, settings, Quick Access Menu, and power controls.
- **Built-in Virtual Keyboard:** On-screen controller keyboard for search, settings, and credential entry without touching a physical keyboard.
- **Zero-Flash Game Handoff:** Smooth launch overlay, Now Playing bar/overlay, and real game termination directly from the Quick Access Menu.

### ASUS ROG Ally & Handheld Hardware Control
- **Safe TDP & Power Profiles:** Applies ASUS ACPI/WMI TDP limits via a persistent pre-compiled C#/.NET hardware daemon without terminating `AsusOptimization` or `ArmouryCrateControlInterface`, preserving native fan curves.
- **Modern Standby Wake Recovery:** Automatically re-applies your active TDP profile after sleep/resume.
- **Hardware Telemetry & Quick Access Menu:** Live battery, CPU/GPU/TDP telemetry, brightness, volume, refresh rate, and a controller-navigable console power strip (`Sleep`, `Desktop`, `Restart`, `Shut Down`).
- **ROG Ally Physical Button Listener:** Native HID listener (`VID_0B05`) for handheld quick-access / command-center buttons.

### Native Windows 11 Full Screen Experience (FSE) Home Shell
- **First-Class Windows 11 FSE Integration:** Ships with an in-place MSIX identity (`AppxManifest.xml`, `CustomCapability.SCCD`, `resources.pri`) registered via `Add-AppxPackage -Register`, allowing AllyDeck to appear directly in **Windows Settings → Gaming → Full Screen Experience** alongside Xbox.
- **Automatic Installer Hook:** The NSIS installer (`build/installer.nsh`) automatically registers the FSE Home Shell identity on install and cleans up on uninstall.

### Ubisoft Connect Legacy Auto-Login Vault
- **Encrypted Local Storage:** Stores your Ubisoft Connect password encrypted per-user with **Windows DPAPI** (`Settings → Stores`).
- **Automatic Popup Fill:** Detects `upc.exe` legacy login popups via Win32 `EnumWindows` and automatically fills and submits the password so legacy Ubisoft titles launch seamlessly with controller-only play and uninterrupted playtime tracking.

---

## Architecture

AllyDeck runs as a local Electron desktop shell backed by an Express API and a persistent PowerShell/C# hardware worker:

```text
├── electron/                 # Electron main process, window lifecycle & FSE shell integration
│   └── main.cjs
├── src/
│   ├── components/           # React UI (GameGrid, HeroBanner, QuickAccessMenu, SettingsModal, etc.)
│   ├── hooks/                # Gamepad navigation (useGamepadNav) & input gating
│   ├── server/               # Express API, native scanners, metadata providers, hardwareDaemon & persistentWorker.ps1
│   ├── services/
│   │   ├── hardware/         # TDP/hardware service, Windows FSE service, launcher shell
│   │   ├── metadata/         # SteamGridDB & HowLongToBeat clients
│   │   ├── scanners/         # Steam, Epic, GOG, Xbox, Sideload, Emulator scanners
│   │   ├── sound/            # UI navigation sound engine
│   │   └── processWatchdog.ts# Active game & secondary-launcher process tracking
│   ├── types/                # Shared TypeScript interfaces
│   └── utils/                # Helpers (storage badges, etc.)
├── fse-identity/             # Windows 11 FSE AppxManifest.xml, CustomCapability.SCCD, resources.pri & manage-fse.ps1
├── build/                    # NSIS installer hooks (installer.nsh)
└── scripts/                  # Build & FSE identity generation scripts
```

**Tech Stack:** Electron 43 · React 19 · TypeScript · Tailwind CSS · Vite · Express 5 · PowerShell / C# Win32 & ACPI/WMI Hardware Daemon

---

## Getting Started

### Prerequisites
- **OS:** Windows 11 (x64)
- **Runtime:** Node.js 20+ and npm
- **Windows Developer Mode** enabled (required for in-place unsigned MSIX/FSE registration)

### Install Dependencies
```bash
npm install
```

### Development
Run the Vite dev server and Electron shell:
```bash
# Terminal 1: Start Vite + Express API
npm run dev

# Terminal 2: Launch Electron against the dev server
npm run electron:dev
```

### Production Build & Windows Installer
Compile the frontend, backend server bundle, and package the Windows NSIS installer into `release/` (git-ignored):
```bash
# Build frontend + server only
npm run build

# Build and package Windows NSIS installer (.exe)
npm run package
```

---

## Windows 11 FSE Notes
- After installing via the packaged NSIS installer (or running `fse-identity/manage-fse.ps1`), open **Windows Settings → Gaming → Full Screen Experience** and select **AllyDeck** as your Home app.
- For startup without FSE, `Register-AllyDeck-Startup.bat` / `Register-AllyDeck-Startup.ps1` are included to register a Windows startup task.

---

## License

MIT
