import { effect, inject, Injectable, signal } from '@angular/core';
import { catchError, from, of, switchMap } from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import {
  injectTexts,
  messageText,
  type Message,
  type WrongAnswerExplanationRead,
  type WrongAnswerRead,
  type WrongAnswerSummaryRead,
} from '../../core/domain';
import { CertPrepHttpResourceClient } from '../../core/data';
import { OperationStore, RequestErrorWording } from '../../core/data';
import { ProjectStore } from '../../projects/data';
import type { WrongAnswerExplanationState } from '../domain';
import {
  EMPTY_ANSWER_KEY_CORRECTION,
  EMPTY_EXPLANATION_STATE,
  PRACTICE_TEXTS,
} from '../domain';

@Injectable({ providedIn: 'root' })
export class WrongAnswerRetryStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly resources = inject(CertPrepHttpResourceClient);
  private readonly reviewQueryEnabled = signal(false);

  private readonly wrongAnswersResource = this.resources.wrongAnswers(() =>
    this.reviewQueryEnabled() ? this.projects.selectedProjectId() : null,
  );
  private readonly summaryResource = this.resources.wrongAnswerSummary(() =>
    this.reviewQueryEnabled() ? this.projects.selectedProjectId() : null,
  );
  readonly wrongAnswers = signal<WrongAnswerRead[]>([]);
  readonly summary = signal<WrongAnswerSummaryRead | null>(null);
  readonly explanations = signal<
    Record<string, WrongAnswerExplanationState<Message>>
  >({});
  readonly answerKeyCorrection = signal(EMPTY_ANSWER_KEY_CORRECTION);
  private readonly explanationSync = effect(() => {
    const status = this.wrongAnswersResource.status();
    if (status === 'resolved' || status === 'local') {
      const wrongAnswers = this.wrongAnswersResource.value();
      this.wrongAnswers.set(wrongAnswers);
      this.pruneExplanations(wrongAnswers);
    }

    const summaryStatus = this.summaryResource.status();
    if (summaryStatus === 'resolved' || summaryStatus === 'local') {
      this.summary.set(this.summaryResource.value());
    }
  });

  load(projectId: string): void {
    if (this.projects.selectedProject()?.id !== projectId) {
      return;
    }
    if (!this.reviewQueryEnabled()) {
      this.reviewQueryEnabled.set(true);
      return;
    }
    this.wrongAnswersResource.reload();
    this.summaryResource.reload();
  }

  reset(): void {
    this.wrongAnswers.set([]);
    this.summary.set(null);
    this.wrongAnswersResource.set([]);
    this.summaryResource.set(null);
    this.explanations.set({});
    this.answerKeyCorrection.set(EMPTY_ANSWER_KEY_CORRECTION);
  }

  correctAnswerKey(questionId: string, answer: string): void {
    const project = this.projects.selectedProject();
    if (project === null || answer.length === 0) {
      return;
    }

    this.answerKeyCorrection.set({
      questionId,
      saving: true,
      message: null,
      error: null,
    });
    this.operations
      .run(
        'review',
        'Answer key corrected',
        (signal) =>
          from(
            this.api.updateQuestion(
              project.id,
              questionId,
              // The AI rationale argued for the wrong key, so it is cleared with the correction.
              { answer, answer_key_source: 'manual', rationale: '' },
              { signal },
            ),
          ).pipe(
            switchMap(() =>
              this.api.regradePracticeQuestion(project.id, questionId, {
                signal,
              }),
            ),
          ),
      )
      .subscribe((result) => {
        if (result === null) {
          this.answerKeyCorrection.set({
            questionId,
            saving: false,
            message: null,
            error:
              this.operations.error.message() ??
              (() => this.texts().retryPage.keyNotCorrected),
          });
          return;
        }

        this.answerKeyCorrection.set({
          questionId,
          saving: false,
          message: () =>
            this.texts().retryPage.keyCorrected(result.regraded_attempts),
          error: null,
        });
        this.load(project.id);
      });
  }

  refresh(): void {
    const project = this.projects.selectedProject();
    if (project === null) {
      this.operations.fail(
        () => this.texts().messages.projectRequiredForRefresh,
      );
      return;
    }

    if (!this.reviewQueryEnabled()) {
      this.reviewQueryEnabled.set(true);
      this.operations.status.set('Review refreshed');
      return;
    }
    this.wrongAnswersResource.reload();
    this.summaryResource.reload();
    this.operations.status.set('Review refreshed');
  }

  explanationFor(attemptId: string): WrongAnswerExplanationState {
    const state = this.explanations()[attemptId] ?? EMPTY_EXPLANATION_STATE;
    return {
      ...state,
      result: state.result === null ? null : messageText(state.result),
      error: state.error === null ? null : messageText(state.error),
    };
  }

  discussMistake(wrongAnswer: WrongAnswerRead): void {
    const project = this.projects.selectedProject();
    if (project === null) {
      this.setFallback(
        wrongAnswer,
        () => this.texts().retryPage.projectRequiredForExplanation,
      );
      return;
    }

    this.setExplanation(wrongAnswer.attempt_id, {
      loading: true,
      result: null,
      error: null,
      fallback: false,
    });

    let requestError: Message | null = null;
    this.operations
      .run(
        'review',
        'AI explanation ready',
        (signal) =>
          from(
            this.api.explainWrongAnswer(project.id, wrongAnswer.attempt_id, {
              signal,
            }),
          ).pipe(
            catchError((error: unknown) => {
              requestError = this.errorMessage(error);
              this.operations.error.set(requestError);
              return of(null as unknown as WrongAnswerExplanationRead);
            }),
          ),
        () => true,
      )
      .subscribe((response) => {
        if (response === null) {
          this.setFallback(
            wrongAnswer,
            requestError ?? (() => this.texts().retryPage.explanationUnavailable),
          );
          return;
        }
        const explanation = this.extractExplanation(response);
        if (explanation === null) {
          this.setFallback(
            wrongAnswer,
            () => this.texts().retryPage.explanationEmpty,
          );
          return;
        }

        this.setExplanation(wrongAnswer.attempt_id, {
          loading: false,
          result: explanation,
          error: null,
          fallback: response.fallback,
        });
      });
  }

  private extractExplanation(
    response: WrongAnswerExplanationRead,
  ): string | null {
    return this.nonEmpty(response.explanation);
  }

  private nonEmpty(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0
      ? value.trim()
      : null;
  }

  private setFallback(wrongAnswer: WrongAnswerRead, error: Message): void {
    this.setExplanation(wrongAnswer.attempt_id, {
      loading: false,
      result: () => this.fallbackExplanation(wrongAnswer),
      error,
      fallback: true,
    });
  }

  private fallbackExplanation(wrongAnswer: WrongAnswerRead): string {
    return this.texts().retryPage.fallback({
      selected: wrongAnswer.selected_answer,
      correct: wrongAnswer.correct_answer,
      rationale: wrongAnswer.rationale,
      source: wrongAnswer.source_excerpt,
      page: wrongAnswer.citation_page,
    });
  }

  private errorMessage(error: unknown): Message {
    return this.requestErrors.message(
      error,
      () => this.texts().retryPage.explanationUnavailable,
    );
  }

  private setExplanation(
    attemptId: string,
    state: WrongAnswerExplanationState<Message>,
  ): void {
    this.explanations.update((explanations) => ({
      ...explanations,
      [attemptId]: state,
    }));
  }

  private pruneExplanations(wrongAnswers: WrongAnswerRead[]): void {
    const activeAttemptIds = new Set(
      wrongAnswers.map((wrongAnswer) => wrongAnswer.attempt_id),
    );
    this.explanations.update((explanations) =>
      Object.fromEntries(
        Object.entries(explanations).filter(([attemptId]) =>
          activeAttemptIds.has(attemptId),
        ),
      ),
    );
  }
}
