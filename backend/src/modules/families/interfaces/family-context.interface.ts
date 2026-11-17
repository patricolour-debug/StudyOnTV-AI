import type {
  FamilyMemberRole,
  FamilyMemberStatus,
  FamilyStatus,
} from '../../../generated/prisma/enums.js';

export interface FamilyContext {
  userId: string;
  family: {
    id: string;
    name: string;
    status: FamilyStatus;
    createdAt: Date;
    updatedAt: Date;
  };
  member: {
    id: string;
    role: FamilyMemberRole;
    status: FamilyMemberStatus;
    joinedAt: Date;
  };
}

export interface FamilySummary {
  id: string;
  name: string;
  role: FamilyMemberRole;
  joinedAt: Date;
}
