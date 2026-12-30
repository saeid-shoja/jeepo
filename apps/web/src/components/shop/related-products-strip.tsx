'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { HomeProductStrip } from '@/components/home/home-product-strip';
import { ProductCard } from '@/components/shop/product-card';
import { api } from '@/lib/api';

type RelatedProductsStripProps = {
  productId: string;
};

function isAbortError(err: unknown) {
  return err instanceof Error && err.name === 'AbortError';
}

export function RelatedProductsStrip({ productId }: RelatedProductsStripProps) {
  const [items, setItems] = useState<any[]>([]);
  const [loadingFirstBatch, setLoadingFirstBatch] = useState(true);
  const [loadingSecondBatch, setLoadingSecondBatch] = useState(false);
  const [started, setStarted] = useState(false);
  const [hasScrolledDown, setHasScrolledDown] = useState(false);
  const [loadSecondBatch, setLoadSecondBatch] = useState(false);
  const [failedBatch, setFailedBatch] = useState<1 | 2 | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const firstBatchControllerRef = useRef<AbortController | null>(null);
  const secondBatchControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setStarted(false);
    setHasScrolledDown(false);
    setLoadingFirstBatch(true);
    setLoadingSecondBatch(false);
    setLoadSecondBatch(false);
    setFailedBatch(null);
    setItems([]);

    const initialScrollY = window.scrollY;
    if (initialScrollY > 24) setHasScrolledDown(true);
    const onScroll = () => {
      if (window.scrollY <= initialScrollY + 24) return;
      setHasScrolledDown(true);
      window.removeEventListener('scroll', onScroll);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!hasScrolledDown || started || !node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px 0px', threshold: 0 },
    );
    observer.observe(node);

    return () => observer.disconnect();
  }, [hasScrolledDown, started]);

  const fetchFirstBatch = useCallback(async () => {
    firstBatchControllerRef.current?.abort();
    const controller = new AbortController();
    firstBatchControllerRef.current = controller;
    setLoadingFirstBatch(true);
    setFailedBatch(null);

    try {
      const res = await api.products.related(productId, 1, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems(res.products ?? []);
      setLoadSecondBatch(Boolean(res.hasMore));
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return;
      setFailedBatch(1);
    } finally {
      if (!controller.signal.aborted) setLoadingFirstBatch(false);
    }
  }, [productId]);

  useEffect(() => {
    if (!started) return;
    void fetchFirstBatch();
    return () => firstBatchControllerRef.current?.abort();
  }, [fetchFirstBatch, started]);

  const fetchSecondBatch = useCallback(async () => {
    secondBatchControllerRef.current?.abort();
    const controller = new AbortController();
    secondBatchControllerRef.current = controller;
    setLoadingSecondBatch(true);
    setFailedBatch(null);

    try {
      const res = await api.products.related(productId, 2, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems((current) => {
        const knownIds = new Set(current.map((item) => item.id));
        return [...current, ...(res.products ?? []).filter((item) => !knownIds.has(item.id))];
      });
      setLoadSecondBatch(false);
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return;
      setFailedBatch(2);
    } finally {
      if (!controller.signal.aborted) setLoadingSecondBatch(false);
    }
  }, [productId]);

  useEffect(() => {
    if (!started || !loadSecondBatch || loadingFirstBatch) return;

    let firstFrame = 0;
    let secondFrame = 0;
    firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => void fetchSecondBatch());
    });

    return () => {
      secondBatchControllerRef.current?.abort();
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [fetchSecondBatch, loadSecondBatch, loadingFirstBatch, started]);

  if (!loadingFirstBatch && !loadingSecondBatch && items.length === 0 && !failedBatch) return null;

  return (
    <div ref={containerRef} className="container">
      <div className="rounded-2xl border border-border/70 bg-card/70 p-4 shadow-sm sm:p-5">
        <h3 className="mb-2 text-base font-semibold sm:text-lg">محصولات مرتبط</h3>
        <HomeProductStrip
          loading={loadingFirstBatch || (!items.length && loadingSecondBatch) || !started}
          items={items}
          emptyMessage=""
          getItemKey={(product) => product.id}
          renderItem={(product) => <ProductCard product={product} />}
        />
        {loadingSecondBatch && items.length > 0 && (
          <p className="text-muted-foreground mt-3 text-center text-xs" role="status">
            در حال بارگذاری بقیه محصولات مشابه…
          </p>
        )}
        {failedBatch && (
          <button
            type="button"
            className="text-primary mt-3 block w-full text-center text-sm hover:underline"
            onClick={() => void (failedBatch === 1 ? fetchFirstBatch() : fetchSecondBatch())}
          >
            بارگذاری محصولات مشابه ناموفق بود؛ تلاش دوباره
          </button>
        )}
      </div>
    </div>
  );
}
