import { computed, inject, Injectable } from '@angular/core';
import { QuestionsStore } from './questions.store';

/** The questions of the active source that the learner sees and can edit. */
@Injectable({ providedIn: 'root' })
export class ShownQuestionsStore {
  private readonly store = inject(QuestionsStore);

  /**
   * Order questions with no playable answer. No practice asks them before the learner chooses one.
   * They wait for it also when the learner has written the blanks.
   */
  readonly withoutAnswer = computed(() =>
    this.store
      .activeSourceQuestions()
      .filter(
        (question) =>
          question.item_kind === 'word_order' && !this.store.isPlayableQuestion(question),
      ),
  );
  /** Those that wait for the learner come first. */
  readonly questions = computed(() => [
    ...this.withoutAnswer(),
    ...this.store.activeSourcePlayableQuestions(),
  ]);
}
