import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

/** Maximum length of a department Description (same limit as reporting group/category descriptions). */
export const DEPARTMENT_DESCRIPTION_MAX_LENGTH = 5000;

export class CreateDepartmentDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({
    description:
      'Optional Description of the department (max 5000 characters). Leading/trailing spaces are trimmed; ' +
      'an empty string or null clears it.',
    example: 'Prepares and cooks all food for the restaurant.',
    maxLength: DEPARTMENT_DESCRIPTION_MAX_LENGTH,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(DEPARTMENT_DESCRIPTION_MAX_LENGTH, {
    message: `Description must not exceed ${DEPARTMENT_DESCRIPTION_MAX_LENGTH} characters.`,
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
