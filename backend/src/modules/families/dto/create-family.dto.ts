import { Transform, type TransformFnParams } from 'class-transformer';
import { IsString, Length } from 'class-validator';

function trimName({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : (value as unknown);
}

export class CreateFamilyDto {
  @Transform(trimName)
  @IsString()
  @Length(1, 100, {
    message: 'name must be between 1 and 100 characters',
  })
  name!: string;
}
