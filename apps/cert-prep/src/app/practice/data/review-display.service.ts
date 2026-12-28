import { inject, Injectable } from '@angular/core';
import {
  CURRENT_LANGUAGE,
  injectTexts,
  recordingTimeRange,
  type ReviewedAnswerRead,
} from '../../core/domain';
import {
  calendarDayLabel,
  PRACTICE_TEXTS,
  type QuestionCitation,
  type ReviewEffect,
  type SourceLabel,
} from '../domain';

@Injectable({ providedIn: 'root' })
export class ReviewDisplayService {
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly texts = injectTexts(PRACTICE_TEXTS);

  /**
   * What an answer did to the review of its question, and when that goes on. The
   * date is said, never "today": it stays true on a page that is left open.
   */
  reviewOutcome(review: ReviewedAnswerRead): readonly string[] {
    const texts = this.texts().review;
    const effect = texts.effects[review.effect as ReviewEffect];
    if (review.next_review_on === null) {
      return [effect(review.review_days_done)];
    }
    const day = calendarDayLabel(review.next_review_on, this.language());
    return [
      effect(review.review_days_done),
      review.is_due ? texts.stillDue(day) : texts.next(day),
    ];
  }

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
}
