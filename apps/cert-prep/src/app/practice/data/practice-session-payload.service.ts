import { Injectable } from '@angular/core';
import {
  MAX_PRACTICE_QUESTIONS,
  type PracticeSessionMode,
  type PracticeSessionPayload,
} from '../domain';

/**
 * Builds validated practice-session payloads from current project state.
 */
@Injectable({ providedIn: 'root' })
export class PracticeSessionPayloadService {
  clampQuestionCount(value: string | number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? this.withinLimit(Math.round(parsed)) : 1;
  }

  effectiveRandomQuestionCount(
    sessionQuestionCount: number,
    questionCount: number,
  ): number {
    if (questionCount <= 0) {
      return 0;
    }

    return Math.min(sessionQuestionCount, questionCount);
  }

  createPayload(args: {
    readonly mode: PracticeSessionMode;
    readonly wholeSourceId: string | null;
    readonly selectedSourceQuestionCount: number;
    readonly sessionQuestionCount: number;
    readonly questionCount: number;
    readonly wrongAttemptIds: readonly string[];
  }): PracticeSessionPayload {
    if (args.mode === 'review_retry') {
      return this.createRetryPayload(args.wrongAttemptIds);
    }
    if (args.mode === 'full_source') {
      return {
        mode: args.mode,
        source_id: args.wholeSourceId ?? undefined,
        question_count: this.withinLimit(args.selectedSourceQuestionCount),
      };
    }

    return {
      mode: args.mode,
      question_count: this.withinLimit(
        this.effectiveRandomQuestionCount(
          args.sessionQuestionCount,
          args.questionCount,
        ),
      ),
    };
  }

  createRetryPayload(attemptIds: readonly string[]): PracticeSessionPayload {
    return {
      mode: 'review_retry',
      wrong_attempt_ids: attemptIds.slice(0, MAX_PRACTICE_QUESTIONS),
      question_count: this.withinLimit(attemptIds.length),
    };
  }

  private withinLimit(count: number): number {
    return Math.min(MAX_PRACTICE_QUESTIONS, Math.max(1, count));
  }
}
