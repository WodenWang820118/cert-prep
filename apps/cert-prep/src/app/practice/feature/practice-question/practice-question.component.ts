import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { injectTexts } from '../../../core/domain';
import { ReviewDisplayService } from '../../data';
import {
  PRACTICE_TEXTS,
  type QuestionPassage,
  type ShownQuestion,
} from '../../domain';
import {
  AnswerComparisonComponent,
  AnswerExplanationComponent,
  BlanksNotReadComponent,
  ChoiceListComponent,
  RationaleComponent,
  SourceQuoteComponent,
} from '../../ui';

/**
 * One question with its choices, and once it is graded, its explanation. What
 * concerns the whole practice stands as content at its head; a review adds the
 * removal of a choice below the choices, and what follows below the explanation.
 */
@Component({
  selector: 'app-practice-question',
  imports: [AnswerComparisonComponent, AnswerExplanationComponent, BlanksNotReadComponent, ChoiceListComponent, RationaleComponent, SourceQuoteComponent],
  templateUrl: './practice-question.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PracticeQuestionComponent {
  readonly shown = input.required<ShownQuestion>();
  readonly selectedAnswer = input.required<string>();
  /** On the page before the question; its heading says that it is there. */
  readonly passage = input<QuestionPassage | null>(null);
  readonly hasUnreadBlanks = input(false);
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
  /** The source and the place in it, as far as they are known. */
  readonly citation = input<string | null>(null);
  /** Whether mistakes are reviewed: an answer then says what it did to that. */
  readonly isReview = input(false);
  /** The wrong choice taken away before the answer, if so. */
  readonly removedChoice = input<string | null>(null);
  readonly answerSelected = output<string>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly display = inject(ReviewDisplayService);
  protected readonly words = computed(() => {
    const { question } = this.shown();
    return question === null
      ? { text: this.texts().session.questionGone, contentLanguage: null }
      : this.display.questionWords(question.question, this.contentLanguage());
  });
  /**
   * What a screen reader adds to the heading. That there is a passage is said
   * there alone; that it was not read is the sentence everybody sees, and so is
   * that about the blanks.
   */
  protected readonly describedBy = computed(() => {
    const ids = ['practice-position'];
    const passage = this.passage();
    if (passage !== null) {
      ids.push(passage.text === null ? 'passage-not-read' : 'practice-passage');
    }
    if (this.hasUnreadBlanks()) ids.push('blanks-not-read');
    return ids.join(' ');
  });
  protected readonly grade = computed(() => {
    const attempt = this.shown().attempt;
    if (attempt === null) return null;
    return attempt.is_correct ? 'right' : 'wrong';
  });
  /** The grade decides; the key may have been corrected since. */
  protected readonly correctAnswer = computed(() => {
    const { attempt, question } = this.shown();
    if (attempt === null) return null;
    if (attempt.is_correct) return attempt.selected_answer;
    const answer = question?.answer ?? '';
    return answer === attempt.selected_answer ? '' : answer;
  });

  private readonly review = computed(() =>
    this.isReview() ? (this.shown().attempt?.review ?? null) : null,
  );
  protected readonly reviewOutcome = computed(() => {
    const { attempt } = this.shown();
    return attempt !== null && this.isReview()
      ? this.display.reviewOutcome(attempt)
      : [];
  });
  /** After a wrong answer the choices themselves show it beside the right one. */
  protected readonly lastWrongAnswer = computed(() =>
    this.shown().attempt?.is_correct
      ? (this.review()?.last_miss_answer ?? null)
      : null,
  );
}
