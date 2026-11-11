import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/** Test-only enum, used to exercise `@IsEnum` validation. */
export enum ProbeRole {
  Parent = 'parent',
  Student = 'student',
}

/** Test-only nested DTO. */
export class ProbeProfileDto {
  @IsString()
  @Length(2, 20)
  nickname!: string;
}

/**
 * Test-only DTO covering the validation cases required by BE-02.
 * It is never registered in the production application.
 */
export class ProbeDto {
  @IsString()
  @Length(2, 20)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(18)
  age!: number;

  @IsEnum(ProbeRole)
  role!: ProbeRole;

  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  tags!: string[];

  @ValidateNested()
  @Type(() => ProbeProfileDto)
  profile!: ProbeProfileDto;
}
