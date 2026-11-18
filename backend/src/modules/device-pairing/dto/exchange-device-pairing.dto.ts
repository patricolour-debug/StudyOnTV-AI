import { IsString, Length, Matches } from 'class-validator';

export class ExchangeDevicePairingDto {
  @IsString()
  @Length(1, 512)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'pairing_code is invalid' })
  pairing_code!: string;

  @IsString()
  @Length(1, 2048)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'signature is invalid' })
  signature!: string;
}
