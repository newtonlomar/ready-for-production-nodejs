const PREFIX = 'rfp.';

/** localStorage can throw (private mode, blocked cookies): every access is guarded. */
export function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    /* storage unavailable: the state simply is not persisted */
  }
}
