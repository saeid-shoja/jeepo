import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const USER_LISTING_SCOPES = ['ALL', 'ACTIVE', 'PENDING', 'ARCHIVED'] as const;

export type UserListingScope = (typeof USER_LISTING_SCOPES)[number];

/**
 * Paged query for a user's own ads.
 * `all=true` keeps the legacy unpaginated response (single call, used by tools
 * and older clients).
 */
export class FindUserProductsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  limit?: number = 12;

  @IsOptional()
  @IsIn(USER_LISTING_SCOPES)
  scope?: UserListingScope = 'ALL';

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return undefined;
  })
  @IsBoolean()
  all?: boolean;
}
