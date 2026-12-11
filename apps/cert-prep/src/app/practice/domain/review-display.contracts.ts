import type { SourceRead } from '../../core/domain';

export type SourceLabel = Pick<SourceRead, 'id' | 'filename'>;

/** Where a question points in its source: a page, or a recording's time range. */
export interface QuestionCitation {
  readonly citation_page: number | null;
  readonly citation_start_ms?: number | null;
  readonly citation_end_ms?: number | null;
}
