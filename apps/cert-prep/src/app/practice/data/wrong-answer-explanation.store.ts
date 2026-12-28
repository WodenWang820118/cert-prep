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
    const asked = this.setExplanation(attemptId, { loading: true });
    const isAwaited = (): boolean =>
      this.projects.selectedProjectId() === projectId &&
      this.explanations()[attemptId] === asked;
    const belongsHere = (): boolean => isAwaited() && this.isShown(attemptId);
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
        // A failure is said beside the button of its mistake, not for the app.
        () => failure === null && belongsHere(),
      )
      .subscribe((result) => {
        if (belongsHere()) {
          this.setExplanation(attemptId, { result, error: failure });
        } else if (isAwaited()) {
          this.drop((id) => id === attemptId);
        }
      });
  }

  /** Of a question whose answer has changed; one still awaited does not come. */
  forget(questionId: string): void {
    const attemptIds = this.wrongAnswers
      .wrongAnswers()
      .filter((wrongAnswer) => wrongAnswer.question_id === questionId)
      .map((wrongAnswer) => wrongAnswer.attempt_id);
    this.drop((id) => attemptIds.includes(id));
  }

  /**
   * Meanwhile the learner may have cleared the mistake. A review shows it also
   * after the right answer that cleared it.
   */
  private isShown(attemptId: string): boolean {
    return (
      this.running.lastMisses().has(attemptId) ||
      this.wrongAnswers
        .wrongAnswers()
        .some((wrongAnswer) => wrongAnswer.attempt_id === attemptId)
    );
  }

  private drop(isDropped: (attemptId: string) => boolean): void {
    this.explanations.update((explanations) =>
      Object.fromEntries(
        Object.entries(explanations).filter(([id]) => !isDropped(id)),
      ),
    );
  }

  private setExplanation(
    attemptId: string,
    state: Partial<WrongAnswerExplanationState<Message>>,
  ): WrongAnswerExplanationState<Message> {
    const explanation = { ...EMPTY_EXPLANATION_STATE, ...state };
    this.explanations.update((explanations) => ({
      ...explanations,
      [attemptId]: explanation,
    }));
    return explanation;
  }
}
