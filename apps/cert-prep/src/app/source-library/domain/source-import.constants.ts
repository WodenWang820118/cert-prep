import type { LanguageHint } from './source-import.contracts';

/** How many files are on their way to the service at the same time. */
export const PARALLEL_UPLOADS = 2;

export const LANGUAGE_HINTS: readonly LanguageHint[] = [
  'auto',
  'ja',
  'zh-Hant',
  'zh-Hans',
  'en',
  'mixed',
];

export const TRANSCRIPT_MUTATION_ACTIONS = [
  'transcript-edit',
  'transcript-translate',
  'transcript-translate-all',
] as const;

export const INITIAL_CHUNK_PREVIEW_LIMIT = 6;
export const CHUNK_PREVIEW_STEP = 6;
