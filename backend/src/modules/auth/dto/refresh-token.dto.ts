import { IsString, Length, Matches } from 'class-validator';

const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;

export class RefreshTokenDto {
  @IsString()
  @Length(32, 512, {
    message: 'refresh_token must be between 32 and 512 characters',
  })
  @Matches(REFRESH_TOKEN_PATTERN, {
    message: 'refresh_token must be a base64url string',
  })
  refresh_token!: string;
}
