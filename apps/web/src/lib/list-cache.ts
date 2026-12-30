'use client';

/**
 * Tiny client-side cache for paginated lists (ads, saved ads, etc.).
 *
 * - Fresh entries (written inside `LIST_CACHE_FRESH_MS`) are shown immediately
 *   and are NOT refetched, so switching dashboard tabs / going to a product
 *   and back costs no network at all.
 * - Stale entries are still painted instantly, then page 1 is refreshed in the
 *   background (stale-while-revalidate).
 * - Entries older than `LIST_CACHE_TTL_MS` are dropped (memory + sessionStorage).
 *
 * The backend invalidates its own list cache on every write, so the short TTL
 * here only keeps data changed from another device/session from going too stale.
 */

export const LIST_CACHE_FRESH_MS = 2 * 60 * 1000;
export const LIST_CACHE_TTL_MS = 30 * 60 * 1000;

type CacheEntry = {
  /** One array per loaded page; pages never fetched are left as empty arrays. */
  pages: unknown[][];
  totalPages: number;
  savedAt: number;
};

export type CachedPage<T> = {
  items: T[];
  totalPages: number;
};

const STORAGE_PREFIX = 'jeepo:list-cache:';
const MAX_STORAGE_KEYS = 12;
const MAX_ITEMS_PER_PAGE = 100;

/** Survives remounts (dashboard tabs); wiped on a full reload. */
const memoryStore = new Map<string, CacheEntry>();

function isBrowser() {
  return typeof window !== 'undefined' && typeof sessionStorage !== 'undefined';
}

function storageKey(key: string) {
  return `${STORAGE_PREFIX}${key}`;
}

function readEntry(key: string): CacheEntry | undefined {
  const fromMemory = memoryStore.get(key);
  if (fromMemory) {
    if (Date.now() - fromMemory.savedAt > LIST_CACHE_TTL_MS) {
      memoryStore.delete(key);
      return undefined;
    }
    return fromMemory;
  }

  if (!isBrowser()) return undefined;
  try {
    const raw = sessionStorage.getItem(storageKey(key));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CacheEntry>;
    if (
      !parsed ||
      !Array.isArray(parsed.pages) ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.totalPages !== 'number' ||
      Date.now() - parsed.savedAt > LIST_CACHE_TTL_MS
    ) {
      sessionStorage.removeItem(storageKey(key));
      return undefined;
    }
    const entry = parsed as CacheEntry;
    memoryStore.set(key, entry);
    return entry;
  } catch {
    return undefined;
  }
}

function pruneStorage(keepKey: string) {
  if (!isBrowser()) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(STORAGE_PREFIX)) keys.push(k);
    }
    if (keys.length <= MAX_STORAGE_KEYS) return;

    const age = (k: string) => {
      try {
        const parsed = JSON.parse(sessionStorage.getItem(k) ?? '{}') as { savedAt?: number };
        return parsed.savedAt ?? 0;
      } catch {
        return 0;
      }
    };
    const keep = storageKey(keepKey);
    const stale = keys.filter((k) => k !== keep).sort((a, b) => age(a) - age(b));
    for (const k of stale.slice(0, keys.length - MAX_STORAGE_KEYS)) {
      sessionStorage.removeItem(k);
    }
  } catch {
    // ignore quota / private mode
  }
}

export function getCachedPage<T>(key: string, page: number): CachedPage<T> | undefined {
  const entry = readEntry(key);
  const cached = entry?.pages[page - 1];
  if (!entry || !Array.isArray(cached) || cached.length === 0) return undefined;
  return { items: cached as T[], totalPages: entry.totalPages };
}

/** Fresh = recent enough that page 1 does not need a background refresh. */
export function isCachedListFresh(key: string): boolean {
  const entry = readEntry(key);
  if (!entry) return false;
  return Date.now() - entry.savedAt <= LIST_CACHE_FRESH_MS;
}

export function setCachedPage<T>(key: string, page: number, payload: CachedPage<T>): void {
  const existing = readEntry(key);
  const pages = existing ? [...existing.pages] : [];
  while (pages.length < page) pages.push([]);
  pages[page - 1] = payload.items.slice(0, MAX_ITEMS_PER_PAGE);

  const entry: CacheEntry = {
    pages,
    totalPages: payload.totalPages,
    savedAt: Date.now(),
  };
  memoryStore.set(key, entry);

  if (!isBrowser()) return;
  try {
    sessionStorage.setItem(storageKey(key), JSON.stringify(entry));
    pruneStorage(key);
  } catch {
    // Quota exceeded: the memory cache alone still avoids refetching.
  }
}

export function dropCachedList(key: string): void {
  memoryStore.delete(key);
  if (!isBrowser()) return;
  try {
    sessionStorage.removeItem(storageKey(key));
  } catch {
    // ignore
  }
}

/** Drop every cached list whose key starts with `prefix`. */
export function dropCachedListsByPrefix(prefix: string): void {
  for (const key of Array.from(memoryStore.keys())) {
    if (key.startsWith(prefix)) memoryStore.delete(key);
  }
  if (!isBrowser()) return;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(STORAGE_PREFIX + prefix)) doomed.push(k);
    }
    for (const k of doomed) sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
}
