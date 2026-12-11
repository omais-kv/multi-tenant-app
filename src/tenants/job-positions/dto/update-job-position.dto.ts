import {Type} from 'class-transformer';
import {ArrayUnique, IsArray, IsInt, IsOptional, IsString, MaxLength, Min} from 'class-validator';

export class UpdateJobPositionDto {
    @IsOptional()
    @IsString()
    @MaxLength(100)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(5000)
    description?: string;

    /** Department this position belongs to. Send null to clear it; an unchanged value is always accepted. */
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    departmentId?: number | null;

    @IsOptional()
    @IsArray()
    @ArrayUnique()
    @Type(() => Number)
    @IsInt({each: true})
    permissionIds?: number[];
}
