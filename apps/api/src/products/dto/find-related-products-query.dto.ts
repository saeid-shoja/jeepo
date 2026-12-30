import { IsIn, IsOptional } from 'class-validator';

export class FindRelatedProductsQueryDto {
  @IsOptional()
  @IsIn(['1', '2'])
  batch?: '1' | '2';
}
