/** The last stock figures seen on this device, kept for reading without a connection. */

const PREFIX = "inspect360_stock:";
const MAX_AGE = 7 * 86_400_000;

export function remember(path: string, data: unknown) {
  try {
    localStorage.setItem(PREFIX + path, JSON.stringify({ data, savedAt: Date.now() }));
  } catch {
    // The device is full or storage is blocked. Reading online still works.
  }
}

export function recall<T>(path: string): { data: T; savedAt: number } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(PREFIX + path) ?? "null");
    return kept && Date.now() - kept.savedAt < MAX_AGE ? kept : null;
  } catch {
    return null;
  }
}

/** Run at sign-out, so the next person on this device can't read them. */
export function forgetStock() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {
    // Nothing kept.
  }
}
