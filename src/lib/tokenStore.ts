const KEYS = {
  replicate: 'optimizeglb.replicateToken',
  tinypng: 'optimizeglb.tinypngKey',
} as const;

export type TokenName = keyof typeof KEYS;

export function getToken(name: TokenName): string {
  try {
    return localStorage.getItem(KEYS[name]) ?? '';
  } catch {
    return '';
  }
}

export function setToken(name: TokenName, value: string) {
  try {
    if (value) localStorage.setItem(KEYS[name], value);
    else localStorage.removeItem(KEYS[name]);
  } catch {
    /* ignore */
  }
}
