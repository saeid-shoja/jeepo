import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  findProvinceNameByCity,
  resolveUserListingLimit,
  shouldShowPublicListingCount,
  USER_ACCOUNT_KIND_LABELS,
} from '@offroad/shared';
import * as bcrypt from 'bcryptjs';
import { ensureUserReferralCode } from '../common/referrals';
import { TtlCache } from '../common/ttl-cache';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService, productListSelect } from '../products/products.service';
import type { ChangePasswordDto, UpdateProfileDto, UserListingScope } from './dto';

/** Owner-facing ads: other people's seller pages also hit these queries. */
const USER_LISTINGS_CACHE_TTL_MS = 20_000;

/** Newest first; strengthened ads float to the top like the public lists. */
const OWNER_LISTING_ORDER = [
  { strengthenedUntil: { sort: 'desc' as const, nulls: 'last' as const } },
  { listedAt: 'desc' as const },
  { createdAt: 'desc' as const },
];

const PROFILE_SELECT = {
  id: true,
  phone: true,
  name: true,
  role: true,
  city: true,
  nationalId: true,
  nationalIdCardImage: true,
  consentSelfieImage: true,
  shopLicenseImage: true,
  address: true,
  postalCode: true,
  bankAccount: true,
  violationReportCount: true,
  walletBalance: true,
  accountKind: true,
  verifiedSeller: true,
  rating: true,
  telegramChatId: true,
  boostCredits: true,
  maxActiveListings: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private productsService: ProductsService,
  ) {}

  /**
   * Short-lived cache for paginated ad lists. Every product write already calls
   * `invalidateListCache()` on ProductsService; keep these keys short so a
   * status change from another device refreshes quickly.
   */
  private readonly adListCache = new TtlCache<{
    products: Record<string, unknown>[];
    total: number;
    page: number;
    totalPages: number;
  }>(USER_LISTINGS_CACHE_TTL_MS);

  async getProfile(userId: string) {
    const [user, activeListingsCount, totalListingsCount, referralCount, referralCode] =
      await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: PROFILE_SELECT,
        }),
        this.prisma.product.count({ where: { userId, status: 'ACTIVE' } }),
        this.prisma.product.count({ where: { userId } }),
        this.prisma.user.count({ where: { referredById: userId } }),
        ensureUserReferralCode(this.prisma, userId),
      ]);
    if (!user) throw new NotFoundException('کاربر یافت نشد');
    return {
      ...user,
      accountKindLabel: USER_ACCOUNT_KIND_LABELS[user.accountKind],
      referralCode,
      referralCount,
      activeListingsCount,
      totalListingsCount,
      unlimitedListings: user.role === 'ADMIN',
    };
  }

  /** Public seller card — no secrets (national ID images, etc.). */
  async getPublicSeller(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        city: true,
        address: true,
        accountKind: true,
        verifiedSeller: true,
        rating: true,
        violationReportCount: true,
        maxActiveListings: true,
        createdAt: true,
        role: true,
      },
    });
    if (!user || user.role === 'ADMIN') {
      throw new NotFoundException('فروشنده یافت نشد');
    }

    const activeListingsCount = await this.prisma.product.count({
      where: { userId, status: 'ACTIVE', advertiser: 'CLIENT' },
    });

    const listingCeiling = resolveUserListingLimit(user.maxActiveListings);
    const showListingCount = shouldShowPublicListingCount(listingCeiling);

    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      city: user.city,
      province: findProvinceNameByCity(user.city) ?? null,
      address: user.address,
      accountKind: user.accountKind,
      accountKindLabel: USER_ACCOUNT_KIND_LABELS[user.accountKind],
      verifiedSeller: user.verifiedSeller,
      rating: user.rating,
      violationReportCount: user.violationReportCount,
      createdAt: user.createdAt,
      activeListingsCount: showListingCount ? activeListingsCount : null,
      listingCeiling,
      showListingCount,
    };
  }

  /** Legacy unpaginated list — kept for tooling and old clients. */
  async getUserProducts(userId: string) {
    const products = await this.prisma.product.findMany({
      where: { userId },
      select: productListSelect,
      orderBy: OWNER_LISTING_ORDER,
    });
    return Promise.all(
      products.map((product) =>
        this.productsService.mapProduct(product, {
          coverImageOnly: true,
          listPayload: true,
        }),
      ),
    );
  }

  /**
   * Paged ads of one user — what the dashboard tab and public seller page load.
   * Only one page of rows is read from the DB and rendered per request.
   */
  async getUserProductsPage(
    userId: string,
    options: {
      page?: number;
      limit?: number;
      scope?: UserListingScope;
    } = {},
  ) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(60, Math.max(1, options.limit ?? 12));
    const scope: UserListingScope = options.scope ?? 'ALL';

    const cacheKey = JSON.stringify({ userId, page, limit, scope });
    const cached = this.adListCache.get(cacheKey);
    if (cached) return cached;

    const where: Record<string, unknown> = { userId };
    if (scope === 'ACTIVE') {
      where.status = 'ACTIVE';
    } else if (scope === 'PENDING') {
      where.status = 'PENDING';
    } else if (scope === 'ARCHIVED') {
      where.status = 'DEPRECATED';
    }

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: productListSelect,
        orderBy: OWNER_LISTING_ORDER,
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    const brandLabels = await this.productsService.getCarBrandLabelMap();
    const result = {
      products: await Promise.all(
        products.map((product) =>
          this.productsService.mapProduct(product, {
            coverImageOnly: true,
            listPayload: true,
            brandLabels,
          }),
        ),
      ),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      scope,
    };
    this.adListCache.set(cacheKey, result);
    return result;
  }

  /**
   * Public ads of a seller, one page at a time. Only ACTIVE client ads are
   * exposed; nothing private (payment state, contact details) is returned.
   */
  async getPublicSellerProducts(sellerId: string, options: { page?: number; limit?: number } = {}) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(60, Math.max(1, options.limit ?? 12));

    const seller = await this.prisma.user.findUnique({
      where: { id: sellerId },
      select: { id: true, role: true },
    });
    if (!seller || seller.role === 'ADMIN') {
      throw new NotFoundException('فروشنده یافت نشد');
    }

    const cacheKey = JSON.stringify({ sellerId, page, limit, public: true });
    const cached = this.adListCache.get(cacheKey);
    if (cached) return cached;

    const where = {
      userId: sellerId,
      status: 'ACTIVE' as const,
      advertiser: 'CLIENT' as const,
    };

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: productListSelect,
        orderBy: OWNER_LISTING_ORDER,
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    const brandLabels = await this.productsService.getCarBrandLabelMap();
    const result = {
      products: await Promise.all(
        products.map((product) =>
          this.productsService.mapProduct(product, {
            coverImageOnly: true,
            listPayload: true,
            brandLabels,
          }),
        ),
      ),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
    this.adListCache.set(cacheKey, result);
    return result;
  }

  async updateProfile(userId: string, data: UpdateProfileDto) {
    const updateData: Record<string, unknown> = {};
    const keys = [
      'name',
      'city',
      'nationalId',
      'nationalIdCardImage',
      'consentSelfieImage',
      'shopLicenseImage',
      'address',
      'postalCode',
      'bankAccount',
      'telegramChatId',
      'accountKind',
    ] as const;
    for (const key of keys) {
      if (data[key] !== undefined) updateData[key] = data[key];
    }

    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: updateData,
        select: {
          id: true,
          phone: true,
          name: true,
          role: true,
          city: true,
          nationalId: true,
          nationalIdCardImage: true,
          consentSelfieImage: true,
          shopLicenseImage: true,
          address: true,
          postalCode: true,
          bankAccount: true,
          walletBalance: true,
          telegramChatId: true,
          accountKind: true,
          verifiedSeller: true,
          rating: true,
          violationReportCount: true,
        },
      });
    } catch {
      throw new BadRequestException('به‌روزرسانی پروفایل ناموفق بود');
    }
  }

  async changePassword(userId: string, data: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });
    if (!user) throw new NotFoundException('کاربر یافت نشد');

    const valid = await bcrypt.compare(data.currentPassword, user.password);
    if (!valid) {
      throw new BadRequestException('رمز عبور فعلی اشتباه است');
    }

    if (data.currentPassword === data.newPassword) {
      throw new BadRequestException('رمز عبور جدید باید با رمز فعلی متفاوت باشد');
    }

    const hashedPassword = await bcrypt.hash(data.newPassword, 12);
    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    return { message: 'رمز عبور با موفقیت تغییر کرد' };
  }
}
