import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { displayChoice } from '../../../authoring/domain';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS } from '../../domain';

/** The last wrong answer beside the right one, which the learner now chose. */
@Component({
  selector: 'app-answer-comparison',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="m-0 grid grid-cols-2 gap-3">
      <div class="border-t-2 border-graded-wrong pt-2">
        <dt class="text-sm text-muted-foreground">
          {{ texts().review.lastWrongAnswer }}
        </dt>
        <dd class="m-0 wrap-anywhere" [attr.lang]="contentLanguage()">{{ wrong() }}</dd>
      </div>
      <div class="border-t-2 border-graded-right pt-2">
        <dt class="text-sm text-muted-foreground">
          {{ texts().session.correctAnswer }}
        </dt>
        <dd class="m-0 wrap-anywhere" [attr.lang]="contentLanguage()">{{ right() }}</dd>
      </div>
    </dl>
  `,
})
export class AnswerComparisonComponent {
  readonly choices = input.required<readonly string[]>();
  readonly lastWrongAnswer = input.required<string>();
  readonly correctAnswer = input.required<string>();
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly wrong = computed(() =>
    displayChoice(this.choices(), this.lastWrongAnswer()),
  );
  protected readonly right = computed(() =>
    displayChoice(this.choices(), this.correctAnswer()),
  );
}
