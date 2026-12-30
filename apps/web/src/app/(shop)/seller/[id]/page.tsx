'use client';

import { formatProductLocationWithProvince, timeAgo } from '@offroad/shared';
import {
  BadgeCheck,
  Calendar,
  Flag,
  MapPin,
  Package,
  PackageSearch,
  Store,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { ProductCard } from '@/components/shop/product-card';
import { ProductsLoadMore } from '@/components/shop/products-load-more';
import { SellerRatingBadge } from '@/components/shop/seller-rating-badge';
import { api } from '@/lib/api';
import { getRestorePagesLoaded, setListPagesLoaded } from '@/lib/list-scroll-restore';
import { useInfiniteList } from '@/lib/use-infinite-list';
import { useRestoreListScroll } from '@/lib/use-restore-list-scroll';

type PublicSeller = {
  id: string;
  name: string;
  phone: string;
  city?: string | null;
  province?: string | null;
  address?: string | null;
  accountKind: string;
  accountKindLabel: string;
  verifiedSeller: boolean;
  rating?: number | null;
  violationReportCount: number;
  createdAt: string;
  activeListingsCount: number | null;
  showListingCount: boolean;
};

/** Two rows of cards on desktop, one on phones — one viewport per request. */
const SELLER_PAGE_SIZE = 12;
const SKELETON_KEYS = Array.from({ length: SELLER_PAGE_SIZE }, (_, i) => `sk-${i}`);

export default function SellerProfilePage() {
  const { id } = useParams<{ id: string }>();
  const [seller, setSeller] = useState<PublicSeller | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    api.users
      .seller(id)
      .then(setSeller)
      .catch(() => setSeller(null))
      .finally(() => setLoading(false));
  }, [id]);

  const fetchPage = async (page: number, signal: AbortSignal) => {
    const res = await api.users.sellerProductsPage(
      id!,
      { page, limit: SELLER_PAGE_SIZE },
      { signal },
    );
    return { items: res.products as any[], totalPages: res.totalPages };
  };

  const {
    items: products,
    initialLoading,
    loadingMore,
    hasMore,
    loadError,
    loadMore,
  } = useInfiniteList<any>({
    queryKey: `seller:${id}:${SELLER_PAGE_SIZE}`,
    enabled: Boolean(id),
    fetchPage,
    getItemId: (item) => String(item.id),
    // Cached per seller page: coming back to this profile paints instantly.
    cacheKey: `seller:${id}:products:${SELLER_PAGE_SIZE}`,
    initialPagesToLoad: getRestorePagesLoaded(),
    onPageChange: setListPagesLoaded,
  });

  useRestoreListScroll(Boolean(id) && !initialLoading && products.length > 0);

  if (loading) {
    return <div className="text-muted-foreground px-4 py-16 text-center">در حال بارگذاری...</div>;
  }

  if (!seller) {
    return <div className="text-muted-foreground px-4 py-16 text-center">فروشنده یافت نشد</div>;
  }

  const location =
    formatProductLocationWithProvince(seller.city, null) ||
    [seller.province, seller.city].filter(Boolean).join('، ');

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">{seller.name}</h1>
          {seller.verifiedSeller ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs text-emerald-800">
              <BadgeCheck className="size-3.5" />
              فروشنده احراز شده
            </span>
          ) : null}
        </div>
        <SellerRatingBadge
          userId={seller.id}
          rating={seller.rating}
          verifiedSeller={seller.verifiedSeller}
        />
      </div>

      <dl className="divide-y rounded-xl border">
        <InfoRow
          icon={<Store className="size-4" />}
          label="نوع حساب"
          value={seller.accountKindLabel}
        />
        <InfoRow
          icon={
            seller.accountKind === 'SHOP' ? (
              <Store className="size-4" />
            ) : (
              <User className="size-4" />
            )
          }
          label="فروشگاه / کاربر"
          value={seller.accountKind === 'SHOP' ? 'فروشگاه' : 'کاربر معمولی'}
        />
        {/* <InfoRow
          icon={<Phone className="size-4" />}
          label="شماره تماس"
          value={seller.phone}
          dir="ltr"
        /> */}
        <InfoRow icon={<MapPin className="size-4" />} label="شهر و استان" value={location || '—'} />
        <InfoRow icon={<MapPin className="size-4" />} label="آدرس" value={seller.address || '—'} />
        <InfoRow
          icon={<Calendar className="size-4" />}
          label="تاریخ ثبت‌نام در جیپو"
          value={new Date(seller.createdAt).toLocaleDateString('fa-IR')}
        />
        <InfoRow
          icon={<Calendar className="size-4" />}
          label="عضویت"
          value={timeAgo(new Date(seller.createdAt))}
        />
        <InfoRow
          icon={<Flag className="size-4" />}
          label="تعداد گزارش تخلف"
          value={seller.violationReportCount.toLocaleString('fa-IR')}
        />
        {seller.showListingCount && seller.activeListingsCount != null ? (
          <InfoRow
            icon={<Package className="size-4" />}
            label="تعداد آگهی فعال"
            value={seller.activeListingsCount.toLocaleString('fa-IR')}
          />
        ) : null}
      </dl>

      {/* Ads load per page as the visitor scrolls, and are cached per seller. */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">آگهی‌های {seller.name}</h2>
          {seller.showListingCount && seller.activeListingsCount != null ? (
            <span className="text-muted-foreground text-xs">
              {seller.activeListingsCount.toLocaleString('fa-IR')} آگهی فعال
            </span>
          ) : null}
        </div>

        {initialLoading && products.length === 0 ? (
          <div className="grid grid-cols-2 gap-4">
            {SKELETON_KEYS.map((key) => (
              <div key={key} className="bg-muted aspect-4/5 animate-pulse rounded-sm" />
            ))}
          </div>
        ) : products.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            <ProductsLoadMore
              hasMore={hasMore}
              loadingMore={loadingMore}
              loadError={loadError}
              onLoadMore={loadMore}
              enabled={!initialLoading}
            />
          </>
        ) : loadError ? (
          <div className="text-muted-foreground flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm">بارگذاری آگهی‌ها ناموفق بود.</p>
            <ProductsLoadMore
              hasMore
              loadingMore={false}
              loadError
              onLoadMore={loadMore}
              enabled={false}
            />
          </div>
        ) : (
          <div className="text-muted-foreground rounded-lg border-2 border-dashed border-gray-300 py-12 text-center">
            <PackageSearch className="mx-auto h-10 w-10 text-gray-300" />
            <p className="mt-3 text-sm">این فروشنده در حال حاضر آگهی فعالی ندارد</p>
            <Link href="/products" className="text-primary mt-2 inline-block text-sm">
              مشاهده بازارچه
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  value,
  dir,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  dir?: 'ltr' | 'rtl';
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="text-muted-foreground mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-muted-foreground text-xs">{label}</dt>
        <dd className="mt-0.5 text-sm font-medium wrap-break-word" dir={dir}>
          {value}
        </dd>
      </div>
    </div>
  );
}
