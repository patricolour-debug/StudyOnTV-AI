import { Transform, type TransformFnParams } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { CHILD_GRADES, CHILD_STATUSES } from '../children.constants.js';

function trimNickname({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : (value as unknown);
}

export class UpdateChildDto {
  @IsOptional()
  @Transform(trimNickname)
  @IsString()
  @Length(1, 50, {
    message: 'nickname must be between 1 and 50 characters',
  })
  nickname?: string;

  @IsOptional()
  @IsIn([...CHILD_GRADES], { message: 'grade is invalid' })
  grade?: (typeof CHILD_GRADES)[number];

  @IsOptional()
  @IsIn([...CHILD_STATUSES], { message: 'status is invalid' })
  status?: (typeof CHILD_STATUSES)[number];
}
