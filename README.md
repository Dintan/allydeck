# AllyDeck

**Console-grade Windows 11 Full Screen Experience (FSE) handheld gaming launcher for ASUS ROG Ally & Windows handheld PCs — built 100% in native Rust + Dioxus Desktop.**

AllyDeck brings a controller-first, cinema-grade console frontend to Windows 11 handhelds with **zero Node.js, zero Electron, and zero PowerShell hardware daemons**—combining native multi-store game discovery, direct ACPI/TDP & hardware telemetry, Windows 11 FSE Home Shell registration, native XInput controller navigation, and an Obsidian Console UI in a single **~9 MB** native executable (**~2.2 MB** Windows NSIS installer).

---

## Features

### Unified Multi-Drive, Multi-Store Game Library
- **Automatic Store & Drive Scanning:** Dynamically discovers mounted internal SSDs, SD cards, and external drives via native Win32 (`GetLogicalDrives` / `GetDriveTypeW` / `GetDiskFreeSpaceExW`) and scans **Steam** (Registry + VDF across all drives), **Epic Games** (`.item` manifests cross-referenced with `LauncherInstalled.dat`), **GOG Galaxy** (Registry + `goggame-*.info`), **Xbox / PC Game Pass** (`XboxGames` across all drives), and **custom folders / standalone executables**.
- **Multi-Source Artwork & Metadata:** Parallel async Rust scraping across **Steam Store** (covers, heroes, wallpapers, backdrops, up to 15 screenshots, logos), **GOG** (covers, Galaxy heroes, HD screenshots, logos, synopses), **Epic Games Store CDN**, **SteamGridDB** (optional API key), **RAWG** (optional API key), and **HowLongToBeat** completion times.
- **Native Playtime Watchdog:** Tracks active game sessions by PID and install directory via `CreateToolhelp32Snapshot` + `QueryFullProcessImageNameW`, records playtime to `%USERPROFILE%\.allydeck\library.json`, and restores AllyDeck cleanly on exit.

### Obsidian Console UI & Native XInput Navigation
- **100% Native XInput Controller Support:** Direct `XInputGetState` polling across the main library, Quick Access Menu (TDP/Refresh/Volume/Brightness), Settings tabs, Game Details tabs, and the built-in Virtual Controller Keyboard.
- **Cinema-First Layout:** Full-bleed hero artwork backdrop, Carousel & Grid modes, Vertical Poster & Square Tile cards, S/M/L sizing, live clock, Now Playing bar, and crisp inline SVG icons.
- **Native Windows File & Artwork Pickers:** Dedicated STA COM `IFileOpenDialog` parented directly to the fullscreen window `HWND` for adding executables, picking folders, and uploading local artwork.

### ASUS ROG Ally & Handheld Hardware Control
- **Direct ACPI TDP & Power Profiles:** Sets ASUS APU power limits (`SPL`, `sPPT`, `fPPT`) directly over `\\.\ATKACPI` `DeviceIoControl` without touching Armoury Crate fan curves, with Windows power plan (`powrprof.dll`) and optional `RyzenAdj` support.
- **Modern Standby Wake Recovery:** Native `WM_POWERBROADCAST` listener automatically re-applies active TDP limits 2 seconds after sleep/resume.
- **Quick Access Menu (QAM):** Live CPU/GPU temperatures, battery %, Core Audio volume (`IAudioEndpointVolume`), WMI brightness (`WmiMonitorBrightnessMethods`), display refresh rate (`ChangeDisplaySettingsExW`), and a console power strip (`Sleep`, `Desktop`, `Restart`, `Shut down`).
- **ROG Ally Physical Button Listener:** Native Win32 Raw Input HID listener (`VID_0B05`) to summon AllyDeck mid-game.

### Native Windows 11 Full Screen Experience (FSE) & Ubisoft Vault
- **Windows 11 FSE Home Shell:** Ships with an in-place MSIX sparse identity (`AppxManifest.xml`, `CustomCapability.SCCD`, `resources.pri`) registered automatically by the NSIS installer so AllyDeck appears in **Windows Settings → Gaming → Full Screen Experience**.
- **Ubisoft Connect DPAPI Auto-Login Vault:** Encrypts your Ubisoft Connect password per-user with native Windows **DPAPI** (`CryptProtectData` / `CryptUnprotectData`) and automatically fills legacy `upc.exe` login popups via Win32 `EnumWindows`.

---

## Architecture

AllyDeck is a pure two-crate Rust workspace:

```text
├── crates/
│   ├── allydeck-core/        # UI-agnostic Rust core library
│   │   └── src/
│   │       ├── hardware/     # Core Audio, Display/WMI Brightness, ASUS ATKACPI, Power, FSE, Process, HID, DPAPI Ubisoft, STA Dialogs
│   │       ├── scanners.rs   # Native Steam, Epic, GOG, Xbox & multi-drive directory scanners
│   │       ├── launcher.rs   # Native process launcher & Steam UAC de-elevation
│   │       ├── metadata.rs   # Async Steam, GOG, Epic, SteamGridDB, RAWG & HLTB providers
│   │       ├── gamepad.rs    # Native Windows XInput controller poller
│   │       ├── storage.rs    # Atomic JSON persistence (~/.allydeck/library.json & settings.json)
│   │       └── directory.rs  # Native Win32 drive & folder explorer
│   └── allydeck-app/         # Dioxus 0.6 Desktop shell & Obsidian Console UI
│       └── src/
│           ├── main.rs       # FSE AUMID, single-instance mutex, power wake hook, custom allydeck-art:// protocol
│           ├── state.rs      # Reactive Dioxus signals calling allydeck-core directly in-process
│           ├── style.css     # Obsidian Console design system
│           └── components/   # TopNav, HeroStage, GameDock, QamDrawer, SettingsDrawer, DetailModal, FolderPicker, VirtualKeyboard, SVG Icons
├── fse-identity/             # Windows 11 FSE AppxManifest.xml, CustomCapability.SCCD, resources.pri & manage-fse.ps1
├── installer/                # NSIS Windows installer script (allydeck-installer.nsi)
└── scripts/                  # Automated versioned release script (build-release.ps1)
```

**Tech Stack:** Rust · Dioxus 0.6 Desktop (WebView2) · `windows-rs` (Win32 / COM / WMI / ACPI / XInput / Raw Input HID / DPAPI) · Tokio · Reqwest (Windows Schannel TLS) · NSIS

---

## Building from Source

### Prerequisites
- **OS:** Windows 11 (x64)
- **Toolchain:** Rust (`stable-x86_64-pc-windows-msvc`) + Visual Studio Build Tools (C++ x64 + Windows 10/11 SDK)
- **Windows Developer Mode** enabled (required for in-place unsigned MSIX/FSE registration)

### Run in Development
```powershell
cargo run --bin AllyDeck
```

### Build a Versioned Release & Windows NSIS Installer
```powershell
.\scripts\build-release.ps1 -Version 3.1.0
```
This stamps the version across all Cargo/FSE/NSIS manifests, compiles the optimized release binary to `target\release\AllyDeck.exe`, and packages `release\AllyDeck_3.1.0_x64-setup.exe`.

---

## License

MIT
