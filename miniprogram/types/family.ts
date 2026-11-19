export type FamilyRole = 'owner' | 'parent' | 'viewer' | string;

export interface FamilySummary {
  id: string;
  name: string;
  role: FamilyRole;
  joined_at: string;
}

export interface SelectedFamily {
  id: string;
  name: string;
  status: string;
  role: FamilyRole;
  joined_at: string;
  created_at: string;
}

export interface CurrentFamiliesData {
  families: FamilySummary[];
  selected_family: SelectedFamily | null;
}
