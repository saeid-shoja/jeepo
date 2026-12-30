const STORAGE_KEY = 'jeepo:list-scroll';
const MAX_SAVED_LISTS = 20;

export type ListScrollState = {
  path: string;
  productId: string;
  y: number;
  /** How many list pages were loaded when the product was opened (for infinite scroll). */
  pagesLoaded: number;
};

let pagesLoaded = 1;

function readSavedLists(): ListScrollState[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const values = Array.isArray(parsed) ? parsed : [parsed];
    return values.filter((value): value is ListScrollState =>
      Boolean(
        value &&
          typeof value === 'object' &&
          'path' in value &&
          typeof value.path === 'string' &&
          'productId' in value &&
          typeof value.productId === 'string' &&
          'y' in value &&
          typeof value.y === 'number',
      ),
    );
  } catch {
    return [];
  }
}

function writeSavedLists(states: ListScrollState[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(states));
  } catch {
    // ignore quota / private mode
  }
}

export function setListPagesLoaded(n: number): void {
  pagesLoaded = Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function getListPagesLoaded(): number {
  return pagesLoaded;
}

export function listScrollKey(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export function saveListScroll(productId: string): void {
  const state: ListScrollState = {
    path: listScrollKey(),
    productId,
    y: window.scrollY,
    pagesLoaded,
  };
  const savedLists = readSavedLists().filter((saved) => saved.path !== state.path);
  savedLists.push(state);
  writeSavedLists(savedLists.slice(-MAX_SAVED_LISTS));
}

export function peekListScroll(path?: string): ListScrollState | null {
  const savedLists = readSavedLists();
  let saved: ListScrollState | undefined;
  for (let index = savedLists.length - 1; index >= 0; index -= 1) {
    if (path == null || savedLists[index].path === path) {
      saved = savedLists[index];
      break;
    }
  }
  if (!saved) return null;
  return {
    ...saved,
    pagesLoaded:
      typeof saved.pagesLoaded === 'number' && saved.pagesLoaded >= 1
        ? Math.floor(saved.pagesLoaded)
        : 1,
  };
}

export function consumeListScroll(path?: string): ListScrollState | null {
  const savedLists = readSavedLists();
  let index = savedLists.length - 1;
  if (path != null) {
    index = -1;
    for (let current = savedLists.length - 1; current >= 0; current -= 1) {
      if (savedLists[current].path === path) {
        index = current;
        break;
      }
    }
  }
  if (index < 0) return null;
  const [state] = savedLists.splice(index, 1);
  writeSavedLists(savedLists);
  return state;
}

export function hasPendingListScrollForCurrentPath(): boolean {
  return peekListScroll(listScrollKey()) != null;
}

/**
 * Pages to preload when returning to a list (at least 1).
 *
 * Uses `peek` (not `consume`) so a mount/remount race — React strict mode, or a
 * dashboard tab switching off and on — cannot throw the saved position away
 * before the list has actually restored.
 */
export function getRestorePagesLoaded(): number {
  const saved = peekListScroll(listScrollKey());
  if (!saved) return 1;
  return saved.pagesLoaded;
}

/** One-time global setting: let the app, not the browser, decide scroll on back. */
export function disableBrowserScrollRestoration(): void {
  if (typeof window === 'undefined') return;
  try {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  } catch {
    // ignore
  }
}
