// import { Type } from 'class-transformer';
// import { ArrayUnique, IsArray, IsNumber, MaxLength } from 'class-validator';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class CreateItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  item_name?: string;

  @IsOptional()
  @IsBoolean({ message: 'Active must be true or false.' })
  is_active?: boolean;

  @ApiPropertyOptional({
    description:
      'Category this item belongs to (categories.id). Must be an existing, active category. Aliases: categoryId, category. Null clears it.',
    example: 1,
    nullable: true,
  })
  @IsOptional()
  @IsInt()
  category_id?: number | null;

  @ApiPropertyOptional({
    description:
      'Default Reporting Group field: reporting category id (reporting_categories). Synced with the item <-> reporting category assignment. Aliases: reporting_category_id, reporting_category_ids, reportingCategoryIds. Null clears it.',
    example: 7,
  })
  @IsOptional()
  reporting_group?: number | number[] | null;

  @IsOptional()
  @IsInt()
  createdBy?: number;

  @IsOptional()
  @IsInt()
  updatedBy?: number;

  // @IsString()
  // @MaxLength(100)
  // itemNo!: string;

  // @IsOptional()
  // @IsString()
  // @MaxLength(5000)
  // description?: string;

  // @IsOptional()
  // @IsString()
  // @MaxLength(100)
  // size?: string;

  // @Type(() => Number)
  // @IsNumber({ maxDecimalPlaces: 2 })
  // cost!: number;

  // @IsOptional()
  // @Type(() => Number)
  // @IsNumber({ maxDecimalPlaces: 2 })
  // par?: number;

  // @IsOptional()
  // @Type(() => Number)
  // @IsInt()
  // vendorId?: number;

  // @IsOptional()
  // isActive?: boolean;

  // @IsOptional()
  // @IsArray()
  // @ArrayUnique()
  // @Type(() => Number)
  // @IsInt({ each: true })
  // reportingCategoryIds?: number[];
}
