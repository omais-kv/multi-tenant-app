import { IsBoolean, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateVendorDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  vendor_name?: string;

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
