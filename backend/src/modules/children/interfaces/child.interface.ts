import type {
  ChildGrade,
  ChildStatus,
} from '../../../generated/prisma/enums.js';

export interface ChildRecord {
  id: string;
  familyId: string;
  nickname: string;
  grade: ChildGrade;
  status: ChildStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateChildInput {
  nickname?: string;
  grade?: ChildGrade;
  status?: ChildStatus;
}
