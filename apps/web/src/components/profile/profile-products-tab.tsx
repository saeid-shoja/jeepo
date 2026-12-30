'use client';

import {
  EXTRA_LISTING_FEE,
  FREE_CLIENT_LISTING_LIMIT,
  FREE_CLIENT_NEW_LISTING_LIMIT,
  LISTING_PAYMENT_GRACE_DAYS,
  PAYMENT_PURPOSES,
} from '@offroad/shared';
import { CreditCard, PackageSearch, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ListingPremiumPaymentDialog } from '@/components/form/premium-listing-payment-dialog';
import { DeleteListingDialog } from '@/components/profile/delete-listing-dialog';
import { ProductListingPremiumActions } from '@/components/profile/product-listing-premium-actions';
import { ProductCard } from '@/components/shop/product-card';
import { ProductsLoadMore } from '@/components/shop/products-load-more';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { dropCachedList, dropCachedListsByPrefix } from '@/lib/list-cache';
import { getRestorePagesLoaded, setListPagesLoaded } from '@/lib/list-scroll-restore';
import { buildPaymentPageUrl } from '@/lib/payment-url';
import { useInfiniteList } from '@/lib/use-infinite-list';
import { useRestoreListScroll } from '@/lib/use-restore-list-scroll';
import { useAuth } from '@/stores/auth-store';

type ProfileProductsTabProps = {
  enabled: boolean;
  onListingsChanged?: () => void;
};

type PendingPaymentState = {
  productId: string;
  listingFee: number;
  paymentDueAt: string | null;
};

type PendingDeleteState = {
  productId: string;
  title: string;
};

type ListingQuota = {
  unlimitedListings?: boolean;
  freeLimit?: number | null;
  activeCount?: number;
  newLimit?: number | null;
  activeNewCount?: number;
  /** Same field as `users.profile().boostCredits`, used by the premium actions. */
  boostCredits?: number;
};

/** One row of cards per view on phones, ~two rows on desktop. */
const PROFILE_PAGE_SIZE = 12;
const PROFILE_LIST_CACHE_PREFIX = 'dashboard:products';
const QUOTA_CACHE_PREFIX = 'dashboard:quota';

const SKELETON_KEYS = Array.from({ length: PROFILE_PAGE_SIZE }, (_, i) => `sk-${i}`);

/** Read the cached quota so the counters render before the request returns. */
function readCachedQuota(cacheKey: string): ListingQuota | null {
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; quota: ListingQuota };
    if (Date.now() - parsed.savedAt > 5 * 60 * 1000) return null;
    return parsed.quota;
  } catch {
    return null;
  }
}

function writeCachedQuota(cacheKey: string, quota: ListingQuota) {
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), quota }));
  } catch {
    // ignore quota / private mode
  }
}

export function ProfileProductsTab({ enabled, onListingsChanged }: ProfileProductsTabProps) {
  const router = useRouter();
  const { user } = useAuth();
  const cacheKey = user?.id
    ? `${PROFILE_LIST_CACHE_PREFIX}:${user.id}:${PROFILE_PAGE_SIZE}`
    : `${PROFILE_LIST_CACHE_PREFIX}:anonymous:${PROFILE_PAGE_SIZE}`;
  const quotaCacheKey = user?.id ? `${QUOTA_CACHE_PREFIX}:${user.id}` : null;
  const [quota, setQuota] = useState<ListingQuota>(
    () => (quotaCacheKey ? readCachedQuota(quotaCacheKey) : null) ?? {},
  );
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);
  const [pendingPayment, setPendingPayment] = useState<PendingPaymentState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteState | null>(null);
  const [deleting, setDeleting] = useState(false);

  const unlimitedListings = Boolean(quota.unlimitedListings);
  const listingFreeLimit = quota.freeLimit ?? FREE_CLIENT_LISTING_LIMIT;
  const activeListingsCount = quota.activeCount ?? 0;
  const newListingLimit = quota.newLimit ?? FREE_CLIENT_NEW_LISTING_LIMIT;
  const activeNewListingsCount = quota.activeNewCount ?? 0;

  const fetchPage = useCallback(async (page: number, signal: AbortSignal) => {
    const res = await api.users.productsPage({ page, limit: PROFILE_PAGE_SIZE }, { signal });
    return { items: res.products as any[], totalPages: res.totalPages };
  }, []);

  const getItemId = useCallback((item: any) => String(item.id), []);

  const {
    items: products,
    initialLoading,
    loadingMore,
    hasMore,
    loadError,
    loadMore,
    refresh,
  } = useInfiniteList<any>({
    queryKey: cacheKey,
    enabled: enabled && Boolean(user?.id),
    fetchPage,
    getItemId,
    cacheKey,
    // Coming back from a product page: reload the pages the user had scrolled.
    initialPagesToLoad: getRestorePagesLoaded(),
    onPageChange: setListPagesLoaded,
  });

  // Restore the exact card the user opened, instead of jumping to the top.
  useRestoreListScroll(enabled && !initialLoading && !loadingMore && products.length > 0);

  const refreshListingQuota = useCallback((cacheKey: string) => {
    return api.products
      .listingQuota()
      .then((next) => {
        setQuota(next);
        writeCachedQuota(cacheKey, next);
      })
      .catch(() => {
        setQuota({});
      });
  }, []);

  useEffect(() => {
    if (!user?.id || !quotaCacheKey) {
      setQuota({});
      return;
    }

    setQuota(readCachedQuota(quotaCacheKey) ?? {});
    if (!enabled) return;
    // The list itself is cached by useInfiniteList; the quota is 4 cheap counts.
    void refreshListingQuota(quotaCacheKey);
  }, [enabled, quotaCacheKey, refreshListingQuota, user?.id]);

  /** After a write: invalidate this list's cache, reload page 1, refresh counts. */
  const afterListingChanged = useCallback(async () => {
    if (!user?.id || !quotaCacheKey) return;
    dropCachedList(cacheKey);
    dropCachedListsByPrefix(`${PROFILE_LIST_CACHE_PREFIX}:${user.id}:`);
    await Promise.all([refresh(), refreshListingQuota(quotaCacheKey)]);
    onListingsChanged?.();
  }, [cacheKey, onListingsChanged, quotaCacheKey, refresh, refreshListingQuota, user?.id]);

  const goToListingPayment = (productId: string) => {
    router.push(buildPaymentPageUrl(productId, PAYMENT_PURPOSES.LISTING_FEE));
  };

  const handleReactivate = async (productId: string) => {
    setReactivatingId(productId);
    try {
      const result = await api.products.reactivate(productId);
      if (result.requiresListingFee) {
        setPendingPayment({
          productId: result.product.id,
          listingFee: result.listingFee,
          paymentDueAt: result.paymentDueAt,
        });
        toast.info(
          `شما ${(result.activeCount ?? activeListingsCount).toLocaleString('fa-IR')} آگهی فعال دارید (سقف رایگان: ${(result.freeLimit ?? listingFreeLimit).toLocaleString('fa-IR')}). برای فعال‌سازی مجدد باید هزینه ثبت آگهی را بپردازید.`,
        );
        await afterListingChanged();
        return;
      }
      toast.success('آگهی با موفقیت فعال شد');
      await afterListingChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'فعال‌سازی آگهی ناموفق بود');
    } finally {
      setReactivatingId(null);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.products.delete(pendingDelete.productId);
      toast.success('آگهی حذف شد');
      setPendingDelete(null);
      await afterListingChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'حذف آگهی ناموفق بود');
    } finally {
      setDeleting(false);
    }
  };

  const quotaLine = (
    <p className="text-muted-foreground mb-3 text-xs sm:text-sm">
      آگهی فعال: {activeListingsCount.toLocaleString('fa-IR')}/
      {unlimitedListings ? 'نامحدود' : listingFreeLimit.toLocaleString('fa-IR')} رایگان · آگهی نو:{' '}
      {activeNewListingsCount.toLocaleString('fa-IR')}/
      {unlimitedListings ? 'نامحدود' : newListingLimit.toLocaleString('fa-IR')}
    </p>
  );

  if (initialLoading && products.length === 0) {
    return (
      <>
        {quotaLine}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {SKELETON_KEYS.map((key) => (
            <div key={key} className="bg-muted aspect-4/5 animate-pulse rounded-sm" />
          ))}
        </div>
      </>
    );
  }

  if (products.length === 0 && !loadError) {
    return (
      <div className="rounded-lg border-2 border-dashed border-gray-300 py-16 text-center">
        <PackageSearch className="mx-auto h-12 w-12 text-gray-300" />
        <p className="mt-4 text-gray-500">هنوز آگهی ثبت نکرده‌اید</p>
        <Link
          href="/products/new"
          className="mt-4 inline-block rounded-sm bg-primary px-6 py-2 text-sm text-white hover:bg-primary-dark"
        >
          ثبت اولین آگهی
        </Link>
      </div>
    );
  }

  return (
    <>
      {quotaLine}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {products.map((product: any) => (
          <div key={product.id} data-product-id={product.id} className="flex flex-col gap-2">
            <ProductCard product={product} />
            {product.awaitingAdminApproval && (
              <div className="space-y-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-2 dark:border-blue-900 dark:bg-blue-950/30">
                <p className="text-center text-[11px] font-medium text-blue-800 dark:text-blue-200">
                  {product.hasGuarantee ? 'در انتظار تأیید تضمین جیپو' : 'در انتظار تأیید مدیر'}
                </p>
                <p className="text-muted-foreground text-center text-[10px]">
                  {product.hasGuarantee
                    ? 'پس از بررسی تیم جیپو، آگهی با نشان تضمین در سایت منتشر می‌شود.'
                    : 'پس از بررسی، آگهی در سایت نمایش داده می‌شود.'}
                </p>
              </div>
            )}
            {product.awaitingListingPayment && (
              <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-2 dark:border-amber-900 dark:bg-amber-950/30">
                <p className="text-center text-[11px] font-medium text-amber-800 dark:text-amber-200">
                  در انتظار پرداخت
                </p>
                {product.listingPaymentDueAt && (
                  <p className="text-muted-foreground text-center text-[10px]">
                    مهلت: {new Date(product.listingPaymentDueAt).toLocaleDateString('fa-IR')}
                  </p>
                )}
                <Button
                  size="sm"
                  className="w-full gap-1"
                  onClick={() => goToListingPayment(product.id)}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  پرداخت و انتشار
                </Button>
              </div>
            )}
            <ProductListingPremiumActions
              product={product}
              onUpdated={refresh}
              boostCredits={quota.boostCredits}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full gap-1 text-destructive hover:bg-destructive/5 hover:text-destructive"
              disabled={deleting && pendingDelete?.productId === product.id}
              onClick={() => setPendingDelete({ productId: product.id, title: product.title })}
            >
              <Trash2
                className={`h-3.5 w-3.5 ${deleting && pendingDelete?.productId === product.id ? 'animate-pulse' : ''}`}
              />
              حذف آگهی
            </Button>
            {product.status === 'DEPRECATED' && (
              <div className="space-y-1 px-1">
                {product.deletionAt && (
                  <p className="text-muted-foreground text-center text-[10px]">
                    حذف خودکار: {new Date(product.deletionAt).toLocaleDateString('fa-IR')}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full gap-1"
                  disabled={reactivatingId === product.id}
                  onClick={() => handleReactivate(product.id)}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${reactivatingId === product.id ? 'animate-spin' : ''}`}
                  />
                  فعال‌سازی مجدد
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Dashboard cards are taller than catalog cards — fetch earlier. */}
      <ProductsLoadMore
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadError={loadError}
        onLoadMore={loadMore}
        enabled={!initialLoading}
      />

      <DeleteListingDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && !deleting && setPendingDelete(null)}
        listingTitle={pendingDelete?.title ?? ''}
        loading={deleting}
        onConfirm={handleDelete}
      />

      <ListingPremiumPaymentDialog
        open={pendingPayment !== null}
        onOpenChange={(open) => !open && setPendingPayment(null)}
        loading={false}
        title="پرداخت هزینه ثبت آگهی"
        description={`شما ${activeListingsCount.toLocaleString('fa-IR')} آگهی فعال دارید و سقف رایگان ${listingFreeLimit.toLocaleString('fa-IR')} است. برای انتشار این آگهی باید هزینه ثبت بپردازید.${
          pendingPayment?.paymentDueAt
            ? ` تا ${new Date(pendingPayment.paymentDueAt).toLocaleDateString('fa-IR')} (${LISTING_PAYMENT_GRACE_DAYS} روز) فرصت دارید.`
            : ''
        }`}
        fee={pendingPayment?.listingFee ?? EXTRA_LISTING_FEE}
        confirmLabel="ادامه به درگاه پرداخت"
        onConfirm={() => {
          if (pendingPayment) {
            setPendingPayment(null);
            goToListingPayment(pendingPayment.productId);
          }
        }}
      />
    </>
  );
}
