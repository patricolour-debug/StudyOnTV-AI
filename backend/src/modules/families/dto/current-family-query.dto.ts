import { IsOptional, IsString, Matches } from 'class-validator';
import { FAMILY_ID_PATTERN } from '../family.constants.js';

export class CurrentFamilyQueryDto {
  @IsOptional()
  @IsString()
  @Matches(FAMILY_ID_PATTERN, { message: 'family_id must be a valid UUID' })
  family_id?: string;
}
