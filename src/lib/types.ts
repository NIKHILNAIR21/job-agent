export type WorkMode = "remote" | "hybrid" | "onsite" | "any";

export interface Profile {
  titles: string[];
  skills: string[];
  yearsExperience: number;
  location: string;
  workMode: WorkMode;
  minScore: number;
  resumeSummary?: string;
}

export const STATUSES = [
  "New",
  "Applied",
  "Interview",
  "Offer",
  "Rejected",
  "Skipped",
] as const;
export type Status = (typeof STATUSES)[number];

export interface Job {
  dateAdded: string;
  title: string;
  company: string;
  location: string;
  mode: string;
  score: number;
  source: string;
  reason: string;
  url: string;
  status: string;
}
