import type { SourceRead } from '../../core/domain';

export type SourceLabel = Pick<SourceRead, 'id' | 'filename'>;

/** The words that name a question on screen. */
export interface QuestionWords {
  readonly text: string;
  /** The `lang` of the source's own text; nothing for words of the interface. */
  readonly contentLanguage: string | null;
}

/** Where a question points in its source: a page, or a recording's time range. */
export interface QuestionCitation {
  readonly citation_page: number | null;
  readonly citation_start_ms?: number | null;
  readonly citation_end_ms?: number | null;
}
