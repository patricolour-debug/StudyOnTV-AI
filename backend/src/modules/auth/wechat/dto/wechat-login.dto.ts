import { IsString, Length, Matches } from 'class-validator';

export class WechatLoginDto {
  @IsString()
  @Length(1, 512, { message: 'code must be between 1 and 512 characters' })
  @Matches(/^\S+$/, { message: 'code must not contain whitespace' })
  code!: string;
}
