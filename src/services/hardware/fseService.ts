export class FseService {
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
   * Toggles Tauri / WebView2 native fullscreen mode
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
