/** Suspend / resume AllyDeck window during game handoff. */

export async function suspendLauncher(): Promise<void> {
  await fetch('/api/system/suspend', { method: 'POST' }).catch(() => {});
}

export async function resumeLauncher(): Promise<void> {
  await fetch('/api/system/resume', { method: 'POST' }).catch(() => {});
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
