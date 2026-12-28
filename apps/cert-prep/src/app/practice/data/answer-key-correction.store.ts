import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { from, switchMap, tap } from 'rxjs';
import {
  CERT_PREP_API,
  OperationStore,
  RequestErrorWording,
} from '../../core/data';
import { injectTexts } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  NO_ANSWER_KEY_CORRECTION,
  PRACTICE_TEXTS,
  type AnswerKeyCorrectionState,
} from '../domain';
import { WrongAnswerExplanationStore } from './wrong-answer-explanation.store';
import { WrongAnswersStore } from './wrong-answers.store';

/** Replaces the answer of a question and grades its attempts again. */
@Injectable({ providedIn: 'root' })
export class AnswerKeyCorrectionStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly explanations = inject(WrongAnswerExplanationStore);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  private readonly byQuestion = linkedSignal<
    string | null,
    Readonly<Record<string, AnswerKeyCorrectionState>>
  >({
    source: this.projects.selectedProjectId,
    computation: () => ({}),
  });
  /** The corrections in the selected project, by question. */
  readonly corrections = this.byQuestion.asReadonly();
  readonly saving = computed(() =>
    Object.values(this.corrections()).some((correction) => correction.saving),
  );

  correctionOf(questionId: string): AnswerKeyCorrectionState {
    return this.corrections()[questionId] ?? NO_ANSWER_KEY_CORRECTION;
  }

  /** Forgets how the correction of a question ended, or of all. */
  clear(questionId?: string): void {
    this.byQuestion.update((corrections) =>
      Object.fromEntries(
        Object.entries(corrections).filter(
          ([id, { saving }]) =>
            saving || (questionId !== undefined && questionId !== id),
        ),
      ),
    );
  }

  /** Forgets how the last one of this question ended, and what went well with others. */
  begin(questionId: string): void {
    this.byQuestion.update((corrections) =>
      Object.fromEntries(
        Object.entries(corrections).filter(
          ([id, { saving, message }]) =>
            saving || (id !== questionId && message === null),
        ),
      ),
    );
  }

  correct(questionId: string, answer: string): void {
    const projectId = this.projects.selectedProjectId();
    if (projectId === null || answer.length === 0) {
      return;
    }
    const belongsHere = (): boolean =>
      this.projects.selectedProjectId() === projectId;

    let replaced = false;
    let failure = (): string => this.texts().mistakes.keyNotCorrected;

    this.setState(questionId, { saving: true });
    this.operations
      .run(
        'review',
        'Answer key corrected',
        (signal) =>
          from(
            this.api.updateQuestion(
              projectId,
              questionId,
              // The explanation argued for the wrong key, so it goes with it.
              { answer, answer_key_source: 'manual', rationale: '' },
              { signal },
            ),
          ).pipe(
            tap(() => {
              replaced = true;
              if (belongsHere()) {
                this.explanations.forget(questionId);
              }
            }),
            switchMap(() =>
              this.api.regradePracticeQuestion(projectId, questionId, {
                signal,
              }),
            ),
            tap({
              error: (error: unknown) => {
                failure = this.requestErrors.message(error, failure);
              },
            }),
          ),
        belongsHere,
      )
      .subscribe((result) => {
        if (!belongsHere()) {
          return;
        }
        // Also when the attempts could not be graded: the answer has changed.
        if (replaced) {
          this.wrongAnswers.load(projectId);
        }
        if (result === null) {
          this.setState(questionId, { error: failure });
          return;
        }
        const message = (): string =>
          this.texts().mistakes.keyCorrected(result.regraded_attempts);
        this.setState(questionId, { message });
      });
  }

  private setState(
    questionId: string,
    state: Partial<AnswerKeyCorrectionState>,
  ): void {
    this.byQuestion.update((corrections) => ({
      ...corrections,
      [questionId]: { ...NO_ANSWER_KEY_CORRECTION, ...state },
    }));
  }
}
