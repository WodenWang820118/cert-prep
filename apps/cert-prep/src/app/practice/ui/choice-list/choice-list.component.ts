import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmRadioGroupImports } from '@spartan-ng/helm/radio-group';
import { displayChoice } from '../../../authoring/domain';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS } from '../../domain';

/**
 * The choices of a question: open, one of them chosen, or graded with the
 * learner's answer and the correct one named in words and colour.
 */
@Component({
  selector: 'app-choice-list',
  imports: [HlmFieldImports, HlmRadioGroupImports],
  templateUrl: './choice-list.component.html',
  styleUrl: './choice-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChoiceListComponent {
  readonly choices = input.required<readonly string[]>();
  readonly chosenAnswer = input.required<string>();
  /** The correct answer once the question is graded, else nothing. */
  readonly correctAnswer = input<string | null>(null);
  /** The wrong choice that was taken away and cannot be chosen any more. */
  readonly removedChoice = input<string | null>(null);
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
  readonly answerSelected = output<string>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly graded = computed(() => this.correctAnswer() !== null);
  protected readonly rows = computed(() => {
    const { review, session: texts } = this.texts();
    const correct = this.correctAnswer();
    return this.choices().map((value) => {
      const chosen = value === this.chosenAnswer();
      // Without a known right answer no choice is right, an empty one neither.
      const right = correct !== '' && value === correct;
      const wrong = correct !== null && chosen && !right;
      const rightMark = chosen ? texts.yourCorrectAnswer : texts.correctAnswer;
      const removed = value === this.removedChoice();
      const removedMark = removed ? review.removed : null;
      const wrongMark = wrong ? texts.yourAnswer : removedMark;
      return {
        value,
        text: displayChoice(this.choices(), value),
        chosen,
        right,
        wrong,
        removed,
        mark: right ? rightMark : wrongMark,
      };
    });
  });
}
