import { IsString, Length, Matches } from 'class-validator';

export class DeviceRefreshDto {
  @IsString()
  @Length(32, 512)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'refresh_token is invalid' })
  refresh_token!: string;
}
