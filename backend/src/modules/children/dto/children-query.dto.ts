import { Transform, type TransformFnParams } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { ChildFamilyQueryDto } from './family-query.dto.js';

function parseBoolean({ value }: TransformFnParams): unknown {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return value as unknown;
}

export class ChildrenQueryDto extends ChildFamilyQueryDto {
  @IsOptional()
  @Transform(parseBoolean)
  @IsBoolean()
  include_inactive?: boolean;
}
