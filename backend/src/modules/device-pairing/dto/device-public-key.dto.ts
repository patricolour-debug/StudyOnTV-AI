import { IsIn, IsString, Matches } from 'class-validator';

export class DevicePublicKeyDto {
  @IsIn(['EC'])
  kty!: 'EC';

  @IsIn(['P-256'])
  crv!: 'P-256';

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message: 'public_key.x must be a base64url P-256 coordinate',
  })
  x!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message: 'public_key.y must be a base64url P-256 coordinate',
  })
  y!: string;
}
