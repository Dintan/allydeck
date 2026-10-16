export class FseService {
  /**
   * Generates Windows Shell Replacement batch script so the ROG Ally boots straight into AllyDeck
   */
  public generateEnableShellScript(appExecutablePath: string = 'C:\\AllyDeck\\AllyDeck.exe'): string {
    return `@echo off
:: =========================================================================
:: AllyDeck - Windows Handheld Shell Mode Installer (ROG Ally / Legion Go)
:: Sets AllyDeck as the default Windows Shell instead of explorer.exe
:: =========================================================================
echo [AllyDeck] Configuring Windows Shell Replacement...
reg add "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon" /v Shell /t REG_SZ /d "${appExecutablePath}" /f

if %ERRORLEVEL% EQU 0 (
    echo [SUCCESS] Windows will now boot directly into AllyDeck console UI!
    echo To revert back to standard Windows Desktop, run disable-fse-shell.bat
) else (
    echo [ERROR] Failed to set Shell registry key. Please run as Administrator.
)
pause
`;
  }

  /**
   * Generates Windows Shell Restoration batch script
   */
  public generateDisableShellScript(): string {
    return `@echo off
:: =========================================================================
:: AllyDeck - Restore Windows Standard Explorer Shell
:: =========================================================================
echo [AllyDeck] Restoring Windows Explorer Shell...
reg add "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon" /v Shell /t REG_SZ /d "explorer.exe" /f

if %ERRORLEVEL% EQU 0 (
    echo [SUCCESS] Windows Desktop explorer.exe restored!
) else (
    echo [ERROR] Failed to restore Shell. Please run as Administrator.
)
pause
`;
  }

  private cachedIsFullscreen: boolean = false;

  public async getFullscreenState(): Promise<boolean> {
    try {
      const res = await fetch('/api/system/fullscreen');
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          this.cachedIsFullscreen = !!data.isFullscreen;
          return this.cachedIsFullscreen;
        }
      }
    } catch {}

    this.cachedIsFullscreen = !!document.fullscreenElement;
    return this.cachedIsFullscreen;
  }

  /**
   * Toggles browser / webview / Electron native fullscreen mode
   */
  public async toggleFullscreen(): Promise<boolean> {
    try {
      const res = await fetch('/api/system/fullscreen', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          this.cachedIsFullscreen = !!data.isFullscreen;
          return this.cachedIsFullscreen;
        }
      }
    } catch {}

    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => {});
      this.cachedIsFullscreen = true;
      return true;
    } else {
      await document.exitFullscreen().catch(() => {});
      this.cachedIsFullscreen = false;
      return false;
    }
  }

  public isFullscreen(): boolean {
    return this.cachedIsFullscreen || !!document.fullscreenElement;
  }
}
