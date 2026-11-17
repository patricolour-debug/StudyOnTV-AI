import { IsString, Length, Matches } from 'class-validator';

export class ConfirmDevicePairingDto {
  @IsString()
  @Length(1, 512)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'pairing_code is invalid' })
  pairing_code!: string;
}
