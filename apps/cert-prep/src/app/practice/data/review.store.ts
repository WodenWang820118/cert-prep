import { computed, inject, Injectable } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { from } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import { removableChoice } from '../domain';
import { RunningPracticeStore } from './running-practice.store';
import { WrongAnswersStore } from './wrong-answers.store';

/** What only a practice of mistakes offers: a choice less, and one question more. */
@Injectable({ providedIn: 'root' })
export class ReviewStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly operations = inject(OperationStore);
  private readonly running = inject(RunningPracticeStore);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  /**
   * The choice that `removeChoice` would take away. Nothing for a question that
   * is no mistake: there is no review day to lose, and no last mistake to keep.
   */
  private readonly removable = computed(() => {
    const session = this.running.session();
    const shown = this.running.shownQuestion();
    if (
      session === null ||
      !this.running.isReview() ||
      !shown?.question ||
      shown.attempt !== null ||
      this.running.removedChoice() !== null
    ) {
      return null;
    }
    const { question } = shown;
    const mistake = this.wrongAnswers
      .wrongAnswers()
      .find((wrongAnswer) => wrongAnswer.question_id === question.id);
    return mistake === undefined
      ? null
      : removableChoice(
          question,
          mistake.selected_answer,
          `${session.id}:${question.id}`,
        );
  });
  readonly canRemoveChoice = computed(() => this.removable() !== null);

  /** Asked for each question once it is graded; the service knows the others. */
  private readonly samePassage = rxResource({
    params: () => {
      const session = this.running.session();
      const shown = this.running.shownQuestion();
      return session !== null &&
        this.running.isReview() &&
        shown?.question &&
        shown.attempt !== null
        ? { session, questionId: shown.question.id }
        : undefined;
    },
    stream: ({ params: { session, questionId }, abortSignal }) =>
      from(
        this.api.findSamePassageQuestion(
          session.project_id,
          session.id,
          questionId,
          { signal: abortSignal },
        ),
      ),
  });
  /** Not when the service fails, either: that is no failure of the review. */
  readonly hasSamePassageQuestion = computed(
    () =>
      this.samePassage.hasValue() &&
      this.samePassage.value().question_id !== null,
  );
  /** Otherwise it has only its place in the source in common with this one. */
  readonly isAboutSamePassage = computed(
    () =>
      this.samePassage.hasValue() &&
      this.samePassage.value().has_same_passage,
  );

  /** Not while an answer is on its way: it was sent with all its choices. */
  removeChoice(): void {
    const choice = this.removable();
    if (choice !== null && !this.operations.isBusyFor('attempt')) {
      this.running.removeChoice(choice);
    }
  }

  /** Adds it right after the graded question, where it is the next open one. */
  addSamePassageQuestion(): void {
    const session = this.running.session();
    const shown = this.running.shownQuestion();
    if (
      session === null ||
      !shown?.question ||
      !this.hasSamePassageQuestion() ||
      this.operations.isBusyFor(['session', 'attempt'])
    ) {
      return;
    }
    const questionId = shown.question.id;
    const isStillOpen = (): boolean => this.running.session() === session;
    this.operations
      .run(
        'session',
        'Question added',
        (signal) =>
          from(
            this.api.addSamePassageQuestion(
              session.project_id,
              session.id,
              questionId,
              { signal },
            ),
          ),
        isStillOpen,
      )
      .subscribe((extended) => {
        if (extended === null || !isStillOpen()) {
          return;
        }
        if (extended.question_ids.length > session.question_ids.length) {
          this.running.extend(extended, questionId);
        } else {
          this.samePassage.reload();
        }
      });
  }
}
