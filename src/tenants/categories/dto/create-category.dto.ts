import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

/** Maximum length of a category Description (same limit as department descriptions). */
export const CATEGORY_DESCRIPTION_MAX_LENGTH = 5000;

export class CreateCategoryDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({
    description:
      'Optional Description of the category (max 5000 characters). Leading/trailing spaces are trimmed; ' +
      'an empty string or null clears it.',
    example: 'Dry goods and pantry staples.',
    maxLength: CATEGORY_DESCRIPTION_MAX_LENGTH,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(CATEGORY_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${CATEGORY_DESCRIPTION_MAX_LENGTH} characters.`,
  })
  description?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'Active must be true or false.' })
  is_active?: boolean;

  @IsOptional()
  @IsInt()
  createdBy?: number;

  @IsOptional()
  @IsInt()
  updatedBy?: number;
}
