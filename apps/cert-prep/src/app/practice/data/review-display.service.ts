import { inject, Injectable } from '@angular/core';
import {
  CURRENT_LANGUAGE,
  injectTexts,
  recordingTimeRange,
  type PracticeAttemptRead,
} from '../../core/domain';
import {
  askedBlank,
  calendarDayLabel,
  PRACTICE_TEXTS,
  presentReview,
  type QuestionCitation,
  type QuestionWords,
  type ReviewEffect,
  type SourceLabel,
} from '../domain';
import { WrongAnswersStore } from './wrong-answers.store';

@Injectable({ providedIn: 'root' })
export class ReviewDisplayService {
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly mistakes = inject(WrongAnswersStore).wrongAnswers;

  /**
   * What an answer did to the review of its question, and when that goes on as
   * it is now; nothing for an answer without a review. The date is said, never
   * "today": it stays true on a page that is left open.
   */
  reviewOutcome(attempt: PracticeAttemptRead): readonly string[] {
    const { review } = attempt;
    if (review === null) {
      return [];
    }
    const texts = this.texts().review;
    const effect = texts.effects[review.effect as ReviewEffect](
      review.review_days_done,
    );
    const { is_due, next_review_on } = presentReview(
      attempt,
      review,
      this.mistakes(),
    );
    if (next_review_on === null) {
      return [effect];
    }
    const day = calendarDayLabel(next_review_on, this.language());
    return [effect, is_due ? texts.stillDue(day) : texts.next(day)];
  }

  /** What a question asks, or which blank when it has no words of its own. */
  questionWords(question: string, contentLanguage: string | null): QuestionWords {
    const blank = askedBlank(question);
    return blank === null
      ? { text: question, contentLanguage }
      : { text: this.texts().blank(blank), contentLanguage: null };
  }

  /** `null` for the sources while it is not known which there are. */
  sourceLabel(
    sources: readonly SourceLabel[] | null,
    sourceId: string | null,
  ): string {
    if (sourceId === null) {
      return this.texts().noSource;
    }
    if (sources === null) {
      return this.texts().start.source;
    }
    return (
      sources.find((source) => source.id === sourceId)?.filename ??
      this.texts().removedSource
    );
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
