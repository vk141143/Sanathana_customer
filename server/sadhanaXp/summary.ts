export type CustomerXpSummary = {
  available: boolean;
  reason?: string;
  customerId?: string;
  asOf?: string;
  timezone?: string;
  totalXp?: number;
  level?: { number: number; name: string; nextName: string | null; remainingXp: number; progressPercent: number };
  daily?: { date: string; completionPercent: number; complete: boolean; meditation: boolean; japa: boolean; mantra: boolean; gratitude: boolean };
  streaks?: { category: string; current: number; longest: number }[];
  achievements?: { id: string; name: string; unlockedAt: string }[];
  recent?: { id: string; category: string | null; kind: string; xp: number; createdAt: string }[];
};
