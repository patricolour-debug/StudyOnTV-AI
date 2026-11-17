import { Transform, type TransformFnParams } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

function trimString({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : (value as unknown);
}

export class DeviceHeartbeatDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 50)
  app_version?: string;
}
