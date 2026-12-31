import { computed, inject, Injectable, signal } from '@angular/core';
import { QuestionsStore } from '../../authoring/data';
import type {
  PracticeAttemptRead,
  PracticeSessionRead,
} from '../../core/domain';
import {
  answerSheet,
  practiceQuestionIds,
  type PracticeSessionQuestion,
  type ShownQuestion,
} from '../domain';
import { QuestionPassageService } from './question-passage.service';
import { RemovedChoicesService } from './removed-choices.service';
import { UnreadBlanksService } from './unread-blanks.service';

/** The practice on screen: one question at a time, their grades, the result. */
@Injectable({ providedIn: 'root' })
export class RunningPracticeStore {
  private readonly passages = inject(QuestionPassageService);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly removedChoices = inject(RemovedChoicesService);
  private readonly unreadBlanks = inject(UnreadBlanksService);

  private readonly openedSession = signal<PracticeSessionRead | null>(null);
  readonly session = this.openedSession.asReadonly();
  /** A practice of mistakes: it says of each answer what it did to its review. */
  readonly isReview = computed(() => this.session()?.mode === 'review_retry');
  /** The answer chosen for the next open question, until it is graded. */
  private readonly chosenAnswer = signal('');
  readonly selectedAnswer = this.chosenAnswer.asReadonly();
  private readonly attempts = signal<ReadonlyMap<string, PracticeAttemptRead>>(
    new Map(),
  );
  /** The question on screen; past the last one it is the result. */
  private readonly shownIndex = signal(0);

  private readonly questionIds = computed(() => {
    const session = this.session();
    return session === null ? [] : practiceQuestionIds(session);
  });
  private readonly questions = computed(() => {
    const snapshots = this.session()?.questions ?? [];
    return this.questionIds().map(
      (id) =>
        snapshots.find((question) => question.id === id) ??
        this.liveQuestion(id),
    );
  });
  /** The first question without an answer; past the last one if all have. */
  private readonly nextOpenIndex = computed(() => {
    const attempts = this.attempts();
    const index = this.questionIds().findIndex((id) => !attempts.has(id));
    return index === -1 ? this.questionIds().length : index;
  });
  readonly sessionComplete = computed(
    () =>
      this.questionIds().length > 0 &&
      this.nextOpenIndex() === this.questionIds().length,
  );
  readonly shownQuestion = computed<ShownQuestion | null>(() => {
    const index = this.shownIndex();
    const id = this.questionIds()[index];
    return id === undefined
      ? null
      : {
          number: index + 1,
          total: this.questionIds().length,
          question: this.questions()[index],
          attempt: this.attempts().get(id) ?? null,
        };
  });
  /** What the question on screen is about, if that is a text. */
  readonly shownPassage = computed(() => {
    const question = this.shownQuestion()?.question;
    return question ? this.passages.passageOf(question.id, question) : null;
  });
  /** Whether only the source shows which blank the question on screen asks for. */
  readonly hasUnreadBlanks = computed(() => {
    const question = this.shownQuestion()?.question;
    return question ? this.unreadBlanks.has(question.id) : false;
  });
  /** The choice taken away from the open question on screen. */
  readonly removedChoice = computed(() => {
    const session = this.session();
    const shown = this.shownQuestion();
    return session === null || !shown?.question || shown.attempt !== null
      ? null
      : this.removedChoices.from(session, shown.question.id);
  });
  /** Where a graded question leads: the next open one, or with none the result. */
  readonly nextOpenNumber = computed(() =>
    this.sessionComplete() ? null : this.nextOpenIndex() + 1,
  );
  readonly result = computed(() =>
    this.sessionComplete() && this.shownQuestion() === null
      ? {
          correct: [...this.attempts().values()].filter(
            (attempt) => attempt.is_correct,
          ).length,
          total: this.questionIds().length,
        }
      : null,
  );
  /** The graded questions in their order. */
  readonly answered = computed(() =>
    this.questionIds().flatMap((id, index) => {
      const attempt = this.attempts().get(id);
      return attempt === undefined
        ? []
        : [{ question: this.questions()[index], attempt }];
    }),
  );
  /** The wrong answers its graded questions were missed with, the last of each. */
  readonly lastMisses = computed(
    () =>
      new Set(
        [...this.attempts().values()].map(
          (attempt) => attempt.review?.last_miss_attempt_id,
        ),
      ),
  );
  readonly answerSheet = computed(() =>
    answerSheet({
      questionIds: this.questionIds(),
      questions: this.questions(),
      attempts: this.attempts(),
      shownIndex: this.shownIndex(),
      nextOpenIndex: this.nextOpenIndex(),
      selectedAnswer: this.selectedAnswer(),
    }),
  );

  selectAnswer(choice: string): void {
    if (
      this.shownQuestion()?.attempt === null &&
      choice !== this.removedChoice()
    ) {
      this.chosenAnswer.set(choice);
    }
  }

  /** From the open question on screen; one choice of a question at most. */
  removeChoice(choice: string): void {
    const session = this.session();
    const shown = this.shownQuestion();
    if (
      session === null ||
      !shown?.question ||
      shown.attempt !== null ||
      this.removedChoice() !== null
    ) {
      return;
    }
    this.removedChoices.remember(session, shown.question.id, choice);
    if (this.chosenAnswer() === choice) {
      this.chosenAnswer.set('');
    }
  }

  grade(attempt: PracticeAttemptRead): void {
    this.attempts.update((attempts) =>
      new Map(attempts).set(attempt.question_id, attempt),
    );
    const session = this.session();
    if (session !== null) {
      this.removedChoices.forget(session, attempt.question_id);
    }
    this.chosenAnswer.set('');
  }

  /** From a graded question to the next open one, or to the result. */
  showNext(): void {
    if (this.shownQuestion()?.attempt) {
      this.shownIndex.set(this.nextOpenIndex());
    }
  }

  showQuestion(number: number): void {
    if (this.answerSheet()[number - 1]?.reachable) {
      this.shownIndex.set(number - 1);
    }
  }

  /** Ends the practice whose result is on screen, so another one can start. */
  closeResult(): void {
    if (this.result() !== null) {
      this.open(null);
    }
  }

  /** Shows the first open question of a session, or nothing. */
  open(session: PracticeSessionRead | null): void {
    this.openedSession.set(session);
    this.attempts.set(
      new Map(
        session?.attempts.map((attempt) => [attempt.question_id, attempt]),
      ),
    );
    this.chosenAnswer.set('');
    this.shownIndex.set(this.nextOpenIndex());
  }

  /**
   * The same session with one question more. It is shown to a learner who still
   * looks at the question it was asked for; one who went on stays there.
   */
  extend(session: PracticeSessionRead, askedFor: string): void {
    const shownId = this.questionIds()[this.shownIndex()];
    if (shownId === undefined || shownId === askedFor) {
      this.open(session);
      return;
    }
    this.openedSession.set(session);
    this.shownIndex.set(this.questionIds().indexOf(shownId));
  }

  /** Of a session without copies, only what can still be practised is shown. */
  private liveQuestion(questionId: string): PracticeSessionQuestion | null {
    return (
      this.questionsStore
        .playableQuestions()
        .find((question) => question.id === questionId) ?? null
    );
  }
}
