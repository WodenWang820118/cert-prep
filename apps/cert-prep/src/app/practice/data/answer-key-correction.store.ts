import { inject, Injectable, linkedSignal } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import { injectTexts } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  NO_ANSWER_KEY_CORRECTION,
  PRACTICE_TEXTS,
  type AnswerKeyCorrectionState,
} from '../domain';
import { WrongAnswersStore } from './wrong-answers.store';

/** Replaces the answer of a question and grades its attempts again. */
@Injectable({ providedIn: 'root' })
export class AnswerKeyCorrectionStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  private readonly current = linkedSignal<
    string | null,
    AnswerKeyCorrectionState
  >({
    source: this.projects.selectedProjectId,
    computation: () => NO_ANSWER_KEY_CORRECTION,
  });
  /** The last correction in the selected project. */
  readonly state = this.current.asReadonly();

  /** Forgets how the last correction ended. */
  clear(): void {
    if (!this.current().saving) {
      this.current.set(NO_ANSWER_KEY_CORRECTION);
    }
  }

  correct(questionId: string, answer: string): void {
    const projectId = this.projects.selectedProjectId();
    if (projectId === null || answer.length === 0) {
      return;
    }
    const belongsHere = (): boolean =>
      this.projects.selectedProjectId() === projectId;

    this.setState({ questionId, saving: true });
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
            switchMap(() =>
              this.api.regradePracticeQuestion(projectId, questionId, {
                signal,
              }),
            ),
          ),
        belongsHere,
      )
      .subscribe((result) => {
        if (!belongsHere()) {
          return;
        }
        if (result === null) {
          const error =
            this.operations.error.message() ??
            (() => this.texts().mistakes.keyNotCorrected);
          this.setState({ questionId, error });
          return;
        }
        const message = (): string =>
          this.texts().mistakes.keyCorrected(result.regraded_attempts);
        this.setState({ questionId, message });
        this.wrongAnswers.load(projectId);
      });
  }

  private setState(state: Partial<AnswerKeyCorrectionState>): void {
    this.current.set({ ...NO_ANSWER_KEY_CORRECTION, ...state });
  }
}
