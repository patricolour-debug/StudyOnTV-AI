import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import { DevicePublicKeyDto } from './device-public-key.dto.js';

function trimString({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : (value as unknown);
}

export class InitDevicePairingDto {
  @Transform(trimString)
  @IsString()
  @Length(1, 100)
  display_name!: string;

  @IsIn(['tv', 'mobile', 'tablet', 'unknown'])
  device_type!: 'tv' | 'mobile' | 'tablet' | 'unknown';

  @IsIn(['android'])
  platform!: 'android';

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 100)
  model?: string;

  @Transform(trimString)
  @IsString()
  @Length(1, 50)
  app_version!: string;

  @ValidateNested()
  @Type(() => DevicePublicKeyDto)
  public_key!: DevicePublicKeyDto;
}
