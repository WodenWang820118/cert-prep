import { inject, Injectable } from '@angular/core';
import { QuestionsStore } from '../../authoring/data';
import type { PracticeSessionQuestion, QuestionPassage } from '../domain';
import { questionPassage } from '../domain';

/** The passage of a question in a practice or among the mistakes. */
@Injectable({ providedIn: 'root' })
export class QuestionPassageService {
  private readonly questions = inject(QuestionsStore).questions;

  /**
   * `asked` is the question as the practice kept it. Whether one without a
   * passage should have one, only the question itself still knows.
   */
  passageOf(
    questionId: string,
    asked: Pick<PracticeSessionQuestion, 'passage'>,
  ): QuestionPassage | null {
    return questionPassage(
      asked,
      this.questions().find(({ id }) => id === questionId),
    );
  }
}
