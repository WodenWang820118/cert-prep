import { inject, Injectable, linkedSignal } from '@angular/core';
import { from, tap } from 'rxjs';
import {
  CERT_PREP_API,
  OperationStore,
  RequestErrorWording,
} from '../../core/data';
import {
  CURRENT_LANGUAGE,
  injectTexts,
  messageText,
  type Message,
} from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  EMPTY_EXPLANATION_STATE,
  PRACTICE_TEXTS,
  type WrongAnswerExplanationState,
} from '../domain';
import { RunningPracticeStore } from './running-practice.store';
import { WrongAnswersStore } from './wrong-answers.store';

/** The AI explanations the learner asked for, each with its mistake. */
@Injectable({ providedIn: 'root' })
export class WrongAnswerExplanationStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly running = inject(RunningPracticeStore);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  /** By attempt, for the selected project alone. */
  private readonly explanations = linkedSignal<
    string | null,
    Record<string, WrongAnswerExplanationState<Message>>
  >({
    source: this.projects.selectedProjectId,
    computation: () => ({}),
  });

  explanationFor(attemptId: string): WrongAnswerExplanationState {
    const state = this.explanations()[attemptId] ?? EMPTY_EXPLANATION_STATE;
    return {
      ...state,
      error: state.error === null ? null : messageText(state.error),
    };
  }

  explain(attemptId: string): void {
    const projectId = this.projects.selectedProjectId();
    if (projectId === null) {
      return;
    }
    let failure: Message | null = null;
    const belongsHere = (): boolean => this.isListed(projectId, attemptId);

    this.setExplanation(attemptId, { loading: true });
    this.operations
      .run(
        'review',
        'AI explanation ready',
        (signal) =>
          from(
            this.api.explainWrongAnswer(
              projectId,
              attemptId,
              { language: this.language() },
              { signal },
            ),
          ).pipe(
            tap({
              error: (error: unknown) => {
                failure = this.requestErrors.message(
                  error,
                  () => this.texts().mistakes.explanationUnavailable,
                );
              },
            }),
          ),
        belongsHere,
      )
      .subscribe((result) => {
        if (belongsHere()) {
          this.setExplanation(attemptId, { result, error: failure });
        }
      });
  }

  /**
   * Meanwhile the learner may have changed the project or cleared the mistake. A
   * review shows a mistake also after the right answer that cleared it.
   */
  private isListed(projectId: string, attemptId: string): boolean {
    return (
      this.projects.selectedProjectId() === projectId &&
      (this.running.lastMisses().has(attemptId) ||
        this.wrongAnswers
          .wrongAnswers()
          .some((wrongAnswer) => wrongAnswer.attempt_id === attemptId))
    );
  }

  private setExplanation(
    attemptId: string,
    state: Partial<WrongAnswerExplanationState<Message>>,
  ): void {
    this.explanations.update((explanations) => ({
      ...explanations,
      [attemptId]: { ...EMPTY_EXPLANATION_STATE, ...state },
    }));
  }
}
