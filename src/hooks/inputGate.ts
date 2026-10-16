let isWindowFocused = typeof document !== 'undefined' ? (typeof document.hasFocus === 'function' ? document.hasFocus() : true) : false;

if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => {
    isWindowFocused = true;
  });
  window.addEventListener('blur', () => {
    isWindowFocused = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      isWindowFocused = false;
    } else {
      isWindowFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    }
  });
}

/** True ONLY when AllyDeck is the active, focused foreground window. Returns false on Alt+Tab or background. */
export function isAppInputActive(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.hidden) return false;
  if (!isWindowFocused) return false;
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
  return true;
}
