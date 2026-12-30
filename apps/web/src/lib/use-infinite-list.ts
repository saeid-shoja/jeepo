'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getCachedPage, isCachedListFresh, setCachedPage } from '@/lib/list-cache';

export type PagedListResult<T> = {
  items: T[];
  totalPages: number;
};

type UseInfiniteListOptions<T> = {
  /** Stable key — when it changes, list resets to page 1. */
  queryKey: string;
  enabled?: boolean;
  fetchPage: (page: number, signal: AbortSignal) => Promise<PagedListResult<T>>;
  getItemId: (item: T) => string;
  /** Optional: restore N pages on first load (web scroll restore). */
  initialPagesToLoad?: number;
  onPageChange?: (page: number) => void;
  /**
   * Cache key for `@/lib/list-cache`. When set, loaded pages are stored and a
   * fresh cached list renders instantly with no request; a stale one renders
   * instantly and refreshes page 1 in the background.
   */
  cacheKey?: string;
};

function isAbortError(err: unknown) {
  return err instanceof Error && err.name === 'AbortError';
}

function cachedPagesOf<T>(cacheKey: string, pagesToLoad: number): PagedListResult<T> | null {
  const accumulated: T[] = [];
  let totalPages = 1;
  let loadedPages = 0;

  for (let page = 1; page <= pagesToLoad; page++) {
    const cached = getCachedPage<T>(cacheKey, page);
    if (!cached) break;
    totalPages = cached.totalPages;
    loadedPages = page;
    accumulated.push(...cached.items);
    if (page >= totalPages) break;
  }

  if (loadedPages === 0) return null;

  const seen = new Set<string>();
  const unique = accumulated.filter((item) => {
    const id = (item as { id?: string })?.id;
    if (typeof id !== 'string') return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return { items: unique, totalPages };
}

/**
 * Hybrid infinite list: IntersectionObserver + explicit Load more.
 * Keeps loading lock resettable and does not kill hasMore on network errors.
 * Aborts in-flight requests when queryKey changes.
 */
export function useInfiniteList<T>({
  queryKey,
  enabled = true,
  fetchPage,
  getItemId,
  initialPagesToLoad = 1,
  onPageChange,
  cacheKey,
}: UseInfiniteListOptions<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const pageRef = useRef(1);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const generationRef = useRef(0);
  const fetchPageRef = useRef(fetchPage);
  const getItemIdRef = useRef(getItemId);
  const onPageChangeRef = useRef(onPageChange);
  const initialPagesRef = useRef(initialPagesToLoad);
  const cacheKeyRef = useRef(cacheKey);
  const abortRef = useRef<AbortController | null>(null);

  // Identity of the page currently painted; compared to `cacheKey` to tell
  // "same list, key changed" (e.g. sign-in) from "different list".
  const renderedKeyRef = useRef<string | undefined>(undefined);

  fetchPageRef.current = fetchPage;
  getItemIdRef.current = getItemId;
  onPageChangeRef.current = onPageChange;
  initialPagesRef.current = initialPagesToLoad;
  cacheKeyRef.current = cacheKey;

  const appendUnique = useCallback((prev: T[], next: T[]) => {
    const seen = new Set(prev.map((item) => getItemIdRef.current(item)));
    const fresh = next.filter((item) => !seen.has(getItemIdRef.current(item)));
    return prev.concat(fresh);
  }, []);

  // `items` is read only to decide whether a painted list survives a key change;
  // as a dependency it would re-run the loader on every appended page.
  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      abortRef.current = null;
      setInitialLoading(false);
      setItems([]);
      setHasMore(false);
      hasMoreRef.current = false;
      return;
    }

    const generation = ++generationRef.current;
    abortRef.current?.abort();

    const pagesToLoad = Math.max(1, initialPagesRef.current);

    /**
     * The same list (same cache key) is already painted — only its storage key
     * moved, e.g. the user signed in. Keep the items on screen and refresh them
     * in the background instead of flashing an empty list.
     */
    const sameList = cacheKey != null && renderedKeyRef.current === cacheKey;
    if (sameList && items.length > 0) {
      const controller = new AbortController();
      abortRef.current = controller;
      const refreshFirstPage = async () => {
        try {
          const res = await fetchPageRef.current(1, controller.signal);
          if (controller.signal.aborted || generationRef.current !== generation) return;
          setCachedPage(cacheKey, 1, res);
          setItems((prev) => (prev.length ? appendUnique(res.items, prev) : res.items));
        } catch {
          // Keep the cached list on screen; a stale list beats an empty one.
        }
      };
      void refreshFirstPage();
      return () => {
        controller.abort();
      };
    }

    renderedKeyRef.current = cacheKey;

    const cached = cacheKey == null ? null : cachedPagesOf<T>(cacheKey, pagesToLoad);
    if (cached) {
      setItems(cached.items);
      setInitialLoading(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
      setLoadError(false);
      pageRef.current = Math.max(1, Math.min(pagesToLoad, cached.totalPages || 1));
      const more = pageRef.current < cached.totalPages;
      setHasMore(more);
      hasMoreRef.current = more;
      onPageChangeRef.current?.(pageRef.current);

      // Fresh enough — show it and stop: no request at all.
      if (isCachedListFresh(cacheKey!)) {
        abortRef.current = null;
        return;
      }

      // Stale-while-revalidate: refresh page 1 only, in the background.
      const controller = new AbortController();
      abortRef.current = controller;
      const revalidate = async () => {
        try {
          const res = await fetchPageRef.current(1, controller.signal);
          if (controller.signal.aborted || generationRef.current !== generation) return;
          setCachedPage(cacheKey!, 1, res);
          setItems((prev) => (prev.length ? appendUnique(res.items, prev) : res.items));
        } catch {
          // Keep the cached list on screen.
        }
      };
      void revalidate();
      return () => {
        controller.abort();
      };
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const loadInitial = async () => {
      setInitialLoading(true);
      setLoadingMore(false);
      loadingMoreRef.current = false;
      setLoadError(false);
      setItems([]);
      pageRef.current = 1;
      setHasMore(true);
      hasMoreRef.current = true;
      onPageChangeRef.current?.(1);

      try {
        let all: T[] = [];
        let totalPages = 1;
        let lastPage = 1;

        for (let page = 1; page <= pagesToLoad; page++) {
          const res = await fetchPageRef.current(page, controller.signal);
          if (controller.signal.aborted || generationRef.current !== generation) return;
          if (cacheKey != null) setCachedPage(cacheKey, page, res);

          all = page === 1 ? res.items : appendUnique(all, res.items);
          totalPages = res.totalPages;
          lastPage = page;
          setItems(all);
          pageRef.current = lastPage;
          onPageChangeRef.current?.(lastPage);

          const more = lastPage < totalPages;
          setHasMore(more);
          hasMoreRef.current = more;

          if (page === 1) {
            setInitialLoading(false);
            if (pagesToLoad > 1 && more) {
              setLoadingMore(true);
              loadingMoreRef.current = true;
            }
          }

          if (!more) break;
        }
      } catch (err) {
        if (
          isAbortError(err) ||
          controller.signal.aborted ||
          generationRef.current !== generation
        ) {
          return;
        }
        setItems([]);
        setHasMore(false);
        hasMoreRef.current = false;
        setLoadError(true);
      } finally {
        if (!controller.signal.aborted && generationRef.current === generation) {
          setInitialLoading(false);
          setLoadingMore(false);
          loadingMoreRef.current = false;
        }
      }
    };

    void loadInitial();

    return () => {
      controller.abort();
    };
  }, [enabled, queryKey, cacheKey, appendUnique]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current || initialLoading) return;

    const generation = generationRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadError(false);

    const nextPage = pageRef.current + 1;
    const controller = new AbortController();
    abortRef.current = controller;
    const activeCacheKey = cacheKeyRef.current;

    try {
      const res = await fetchPageRef.current(nextPage, controller.signal);
      if (controller.signal.aborted || generationRef.current !== generation) return;
      if (activeCacheKey != null) setCachedPage(activeCacheKey, nextPage, res);

      setItems((prev) => appendUnique(prev, res.items));
      pageRef.current = nextPage;
      onPageChangeRef.current?.(nextPage);

      const more = nextPage < res.totalPages;
      setHasMore(more);
      hasMoreRef.current = more;
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || generationRef.current !== generation) {
        return;
      }
      // Keep hasMore so user can retry via button / sentinel.
      setLoadError(true);
    } finally {
      // Always clear lock for this attempt (even after query reset race).
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [appendUnique, initialLoading]);

  /** Reset to the first page (after delete/reactivate, or a manual refresh). */
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;

    const pagesToReload = Math.max(1, pageRef.current);
    setLoadError(false);
    try {
      let all: T[] = [];
      let totalPages = 1;
      for (let page = 1; page <= pagesToReload; page++) {
        const res = await fetchPageRef.current(page, controller.signal);
        if (controller.signal.aborted || generationRef.current !== generation) return;
        const activeCacheKey = cacheKeyRef.current;
        if (activeCacheKey != null) setCachedPage(activeCacheKey, page, res);
        all = page === 1 ? res.items : appendUnique(all, res.items);
        totalPages = res.totalPages;
        setItems(all);
        pageRef.current = page;
        onPageChangeRef.current?.(page);
        if (page >= totalPages) break;
      }
      const more = pageRef.current < totalPages;
      setHasMore(more);
      hasMoreRef.current = more;
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || generationRef.current !== generation) {
        return;
      }
      setLoadError(true);
    }
  }, [enabled, appendUnique]);

  return {
    items,
    initialLoading,
    loadingMore,
    hasMore,
    loadError,
    loadMore,
    refresh,
    page: pageRef.current,
  };
}
