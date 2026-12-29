import { inject, Injectable, linkedSignal } from '@angular/core';
import { from, map, Observable, of, tap } from 'rxjs';
import {
  CERT_PREP_API,
  OperationStore,
  RequestErrorWording,
} from '../../core/data';
import {
  injectTexts,
  messageText,
  type Message,
  type WrongAnswerRead,
} from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import { PRACTICE_TEXTS } from '../domain';
import { WrongAnswersStore } from './wrong-answers.store';

/** The last look at an answer: on its way, or why the answer stays hidden. */
interface AnswerLook {
  readonly questionId: string;
  readonly failure: Message | null;
}

/**
 * Tells the service that the learner looks at the answer of a mistake, since a
 * right answer does not count any more that day. The answer is shown only once
 * the service knows it.
 */
@Injectable({ providedIn: 'root' })
export class AnswerLookStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  private readonly last = linkedSignal<string | null, AnswerLook | null>({
    source: this.projects.selectedProjectId,
    computation: () => null,
  });

  /** Why the answer of this question could not be shown, or nothing. */
  failureOf(questionId: string): string | null {
    const look = this.last();
    return look?.questionId === questionId && look.failure !== null
      ? messageText(look.failure)
      : null;
  }

  /** Forgets why an answer could not be shown. */
  clear(): void {
    this.last.update((look) => (look?.failure ? null : look));
  }

  /** Whether the answer may be shown now. A second press waits for the first. */
  look({ attempt_id, question_id }: WrongAnswerRead): Observable<boolean> {
    const projectId = this.projects.selectedProjectId();
    const last = this.last();
    const isOnItsWay =
      last?.questionId === question_id && last.failure === null;
    if (projectId === null || isOnItsWay) {
      return of(false);
    }
    const asked: AnswerLook = { questionId: question_id, failure: null };
    this.last.set(asked);
    const belongsHere = (): boolean =>
      this.projects.selectedProjectId() === projectId;
    let failure: Message | null = null;
    return this.operations
      .run(
        'answer-look',
        'Answer shown',
        (signal) =>
          from(
            this.api.showCorrectAnswer(projectId, attempt_id, { signal }),
          ).pipe(
            tap({
              error: (error: unknown) => {
                failure = this.requestErrors.message(
                  error,
                  () => this.texts().mistakes.answerNotShown,
                );
              },
            }),
          ),
        // A failure is said beside the button of its question, not for the app.
        () => failure === null && belongsHere(),
      )
      .pipe(
        map((mistake) => {
          if (this.last() === asked) {
            this.last.set(failure === null ? null : { ...asked, failure });
          }
          if (mistake === null || !belongsHere()) {
            return false;
          }
          this.wrongAnswers.replace(mistake);
          return true;
        }),
      );
  }
}
