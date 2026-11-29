export type Mode = 'choice' | 'type' | 'listen';
export type Verdict = 'correct' | 'accent' | 'almost' | 'wrong' | 'shown';
export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface Card {
  clozeId: number;
  sentenceId: number;
  mode: Mode;
  collection: string;
  isNew: boolean;
  before: string;
  answer: string;
  after: string;
  translation: string;
  options: string[] | null;
  audioUrl: string | null;
  voice: string | null;
  lemma: string;
  partOfSpeech: string;
  frequencyRank: number;
  seenCount: number;
  authorEs: string;
  authorEn: string;
}

export interface SessionResponse {
  cards: Card[];
  today: { dueRemaining: number; newRemaining: number };
}

export interface ReviewRequest {
  clozeId: number;
  mode: Mode;
  answer: string | null;
  elapsedMs: number;
  hintUsed: boolean;
  clientId?: string;
  answeredAt?: string;
}

export interface ReviewResponse {
  verdict: Verdict;
  rating: Rating;
  correctAnswer: string;
  nextDueAt: string;
  intervalDays: number;
}

export interface KnownResponse {
  nextDueAt: string;
  intervalDays: number;
}

export interface Stats {
  streak: number;
  learnedLemmas: number;
  learnedThisWeek: number;
  retentionPct: number | null;
  targetRetentionPct: number;
  perDay: { date: string; count: number }[];
  today: { reviewed: number; dueRemaining: number; newRemaining: number };
  tomorrow: { due: number; new: number };
  hardest: string[];
}

export interface CollectionInfo {
  slug: string;
  name: string;
  total: number;
  seen: number;
}

export interface ServerSettings {
  newPerDay: number;
  maxReviewsPerDay: number;
  targetRetention: number;
  preferredVoice: string;
  timeZone: string;
}

export interface About {
  sources: { name: string; url: string; license: string; licenseUrl: string }[];
}
