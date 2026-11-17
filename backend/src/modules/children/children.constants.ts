import type { ChildGrade, ChildStatus } from '../../generated/prisma/enums.js';

export const CHILD_GRADES = [
  'preschool',
  'primary_1',
  'primary_2',
  'primary_3',
  'primary_4',
  'primary_5',
  'primary_6',
  'junior_1',
  'junior_2',
  'junior_3',
  'senior_1',
  'senior_2',
  'senior_3',
  'other',
] as const satisfies readonly ChildGrade[];

export type ChildGradeValue = (typeof CHILD_GRADES)[number];

export const CHILD_STATUSES = [
  'active',
  'inactive',
] as const satisfies readonly ChildStatus[];

export type ChildStatusValue = (typeof CHILD_STATUSES)[number];

export const CHILD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CHILD_NOT_FOUND_MESSAGE = '孩子不存在或无权访问';
export const CHILD_INVALID_MESSAGE = '孩子参数不合法';
export const CHILD_NICKNAME_INVALID_MESSAGE = '孩子昵称不合法';
export const CHILD_UPDATE_EMPTY_MESSAGE = '至少提供一个修改字段';

export function isChildGrade(value: unknown): value is ChildGradeValue {
  return (
    typeof value === 'string' &&
    (CHILD_GRADES as readonly string[]).includes(value)
  );
}

export function isChildStatus(value: unknown): value is ChildStatusValue {
  return (
    typeof value === 'string' &&
    (CHILD_STATUSES as readonly string[]).includes(value)
  );
}
