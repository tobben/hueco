import type { components } from '../api/schema';

/**
 * Kontraktstyper kommer ur `src/api/schema.d.ts`, som genereras ur `docs/openapi.json` (`npm run gen:api`).
 * Ändras API:t ska `npm run check:api` (CI) fela tills schemat genererats om, och `tsc` pekar sedan ut var klienten behöver följa med.
 *
 * Här finns bara det som schemat inte uttrycker:
 *  - `Mode`, `Verdict`, `Rating` är klientbegrepp. Schemat har dem som vanliga strängar (ingen enum), så klienten snävar in dem.
 *  - Typer där ett sådant fält ingår skrivs om med `Omit` + den snävare unionen.
 */
type Schemas = components['schemas'];

export type Mode = 'choice' | 'type' | 'listen' | 'translate' | 'dictate';
export type Verdict = 'correct' | 'accent' | 'alternative' | 'almost' | 'wrong' | 'shown';
export type Rating = 'again' | 'hard' | 'good' | 'easy';

export type Card = Omit<Schemas['CardDto'], 'mode'> & { mode: Mode };
export type SessionResponse = Omit<Schemas['SessionDto'], 'cards'> & { cards: Card[] };
export type ReviewRequest = Omit<Schemas['ReviewRequest'], 'mode'> & { mode: Mode };
export type ReviewResponse = Omit<Schemas['ReviewResponse'], 'verdict' | 'rating'> & { verdict: Verdict; rating: Rating };

export type KnownResponse = Schemas['KnownResponse'];
export type Stats = Schemas['StatsDto'];
export type CollectionInfo = Schemas['CollectionDto'];
export type WeakPoint = Schemas['WeakPointDto'];
export type ConjugationSet = Schemas['ConjugationSetDto'];
export type ConjugationItem = Schemas['ConjugationItemDto'];
export type ConjugationForm = Schemas['ConjugationFormDto'];
export type ConjugationTense = Schemas['ConjugationTenseDto'];
export type ErrorStats = Schemas['ErrorStatsDto'];
export type WeekReport = Schemas['WeekReportDto'];
export type WeekReportDay = Schemas['WeekDayDto'];
export type WeekSuggestion = Schemas['WeekSuggestionDto'];
export type ErrorKindStat = Schemas['ErrorKindDto'];
export type ErrorExample = Schemas['ErrorExampleDto'];
export type ServerSettings = Schemas['SettingsDto'];
export type Reminder = Schemas['ReminderDto'];
export type ReminderUpdate = Schemas['ReminderRequest'];
export type About = Schemas['AboutDto'];
export type Lookup = Schemas['LookupDto'];
export type UserWords = Schemas['UserWordsDto'];
export type UserWord = Schemas['UserWordDto'];
export type LookupSense = Schemas['LookupSenseDto'];
export type LookupPart = Schemas['LookupPartDto'];

export type User = Schemas['UserDto'];
export type AuthResponse = Schemas['AuthResponse'];
export type Course = Schemas['CourseInfoDto'];
/** Kontoprofilen. `activeCourseId` är null om användaren inte har någon kurs. */
/** `createdAt` är valfritt på klienten: en äldre server (eller en sparad profil) saknar det, och då visas inget som kräver kontots ålder. */
export type Me = Omit<Schemas['MeDto'], 'createdAt'> & { createdAt?: string | null };

export type PlacementStart = Schemas['PlacementStartDto'];
export type PlacementItem = Schemas['PlacementItemDto'];
export type PlacementResult = Schemas['PlacementResultDto'];
export type PlacementBandResult = Schemas['PlacementBandResultDto'];
export type ExplainStatus = Schemas['ExplainStatusDto'];
export type Explanation = Schemas['ExplanationDto'];
export type HiddenCloze = Schemas['HiddenClozeDto'];
export type AdminReport = Schemas['AdminReportDto'];
export type AdminFeedback = Schemas['AdminFeedbackDto'];
export type AdminFeedbackPage = Schemas['AdminFeedbackPageDto'];
export type ProgressPoint = Schemas['ProgressPointDto'];
export type Progress = Schemas['ProgressDto'];
export type AdminMetrics = Schemas['AdminMetricsDto'];
export type Goal = Schemas['GoalDto'];
export type Level = Schemas['LevelDto'];
export type Shields = Schemas['ShieldsDto'];
export type Achievement = Schemas['AchievementDto'];
export type Achievements = Schemas['AchievementsDto'];

/** Orsaker som servern accepterar för en rapport. */
export type ReportReason = 'bad-sentence' | 'wrong-translation' | 'wrong-audio' | 'other' | 'alternative-answer';
export type ExplainLanguage = 'sv' | 'en';
