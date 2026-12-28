import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS, type ShownQuestion } from '../../domain';
import {
  AnswerExplanationComponent,
  ChoiceListComponent,
  RationaleComponent,
  SourceQuoteComponent,
} from '../../ui';

/**
 * One question with its choices, and once it is graded, its explanation. What
 * concerns the whole practice stands as content at its head.
 */
@Component({
  selector: 'app-practice-question',
  imports: [AnswerExplanationComponent, ChoiceListComponent, RationaleComponent, SourceQuoteComponent],
  templateUrl: './practice-question.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PracticeQuestionComponent {
  readonly shown = input.required<ShownQuestion>();
  readonly selectedAnswer = input.required<string>();
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
  /** The source and the place in it, as far as they are known. */
  readonly citation = input<string | null>(null);
  readonly answerSelected = output<string>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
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
}
