import {Type} from 'class-transformer';
import {ArrayUnique, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min} from 'class-validator';

export class CreateJobPositionDto {
    @IsNotEmpty()
    @IsString()
    @MaxLength(100)
    name: string;

    @IsOptional()
    @IsString()
    @MaxLength(5000)
    description?: string;

    /** Department this position belongs to. Must be an existing, active department. */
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
