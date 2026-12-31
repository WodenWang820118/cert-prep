import { inject, Injectable } from '@angular/core';
import { QuestionsStore } from '../../authoring/data';

/** Whether only the source shows which of its blanks a question asks for. */
@Injectable({ providedIn: 'root' })
export class UnreadBlanksService {
  private readonly questions = inject(QuestionsStore).questions;

  /** The question itself knows; a practice keeps only a copy of its words. */
  has(questionId: string): boolean {
    return (
      this.questions().find(({ id }) => id === questionId)?.blanks_not_read ??
      false
    );
  }
}
