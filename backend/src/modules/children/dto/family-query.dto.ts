import { IsString, Matches } from 'class-validator';
import { CHILD_ID_PATTERN } from '../children.constants.js';

export class ChildFamilyQueryDto {
  @IsString()
  @Matches(CHILD_ID_PATTERN, { message: 'family_id must be a valid UUID' })
  family_id!: string;
}
