import { Injectable } from '@angular/core';
import { injectTexts, recordingTimeRange } from '../../core/domain';
import {
  PRACTICE_TEXTS,
  type QuestionCitation,
  type SourceLabel,
} from '../domain';

@Injectable({ providedIn: 'root' })
export class ReviewDisplayService {
  private readonly texts = injectTexts(PRACTICE_TEXTS);

  sourceLabel(
    sources: readonly SourceLabel[],
    sourceId: string | null,
  ): string | null {
    if (sourceId === null) {
      return null;
    }
    return (
      sources.find((source) => source.id === sourceId)?.filename ??
      sourceId
    );
  }

  requiredSourceLabel(
    sources: readonly SourceLabel[],
    sourceId: string | null,
  ): string {
    return this.sourceLabel(sources, sourceId) ?? this.texts().noSource;
  }

  pageLabel(page: number | null): string {
    return page === null ? this.texts().noPage : this.texts().page(page);
  }

  /** A recording question's time range, as the evidence preview shows it, or its page. */
  citationLabel(citation: QuestionCitation): string {
    const startMs = citation.citation_start_ms ?? null;
    const endMs = citation.citation_end_ms ?? null;
    if (startMs !== null && endMs !== null) {
      return recordingTimeRange(startMs, endMs);
    }
    return this.pageLabel(citation.citation_page);
  }

  /** The source and the place in it, as far as they are known. */
  citedPlace(
    source: string | null,
    citation: QuestionCitation | null,
  ): string | null {
    const hasPlace =
      citation !== null &&
      (citation.citation_page !== null || citation.citation_start_ms != null);
    const place = hasPlace ? this.citationLabel(citation) : null;
    return source !== null && place !== null
      ? this.texts().session.citation(source, place)
      : (source ?? place);
  }

  reviewDateLabel(value: string | null): string {
    return value === null ? this.texts().noDate : value.slice(0, 10);
  }
}
