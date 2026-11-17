/** Suspend / resume AllyDeck window during game handoff and manage active game windows. */

export async function suspendLauncher(pid?: number, installDir?: string): Promise<void> {
  await fetch('/api/system/suspend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pid, installDir }),
  }).catch(() => {});
}

export async function resumeLauncher(): Promise<void> {
  await fetch('/api/system/resume', { method: 'POST' }).catch(() => {});
}

export async function focusGameProcess(pid?: number, installDir?: string): Promise<boolean> {
  try {
    const res = await fetch('/api/process/focus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid, installDir }),
    });
    if (res.ok) {
      const data = await res.json();
      return Boolean(data?.focused);
    }
  } catch {}
  return false;
}

export async function killGameProcess(pid?: number, installDir?: string): Promise<number> {
  try {
    const res = await fetch('/api/process/kill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid, installDir }),
    });
    if (res.ok) {
      const data = await res.json();
      return Number(data?.killed || 0);
    }
  } catch {}
  return 0;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
