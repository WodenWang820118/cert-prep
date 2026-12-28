import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmSeparator } from '@spartan-ng/helm/separator';
import { injectTexts } from '../../../core/domain';
import { AiInferredAnswerBadgeComponent } from '../../../core/ui';
import { PRACTICE_TEXTS } from '../../domain';

/**
 * What follows an answer: the grade, said to a screen reader, the mark of an
 * inferred answer, the explanation, and as content the quote of the source.
 * It is on the page before the grade, so that the grade is announced.
 */
@Component({
  selector: 'app-answer-explanation',
  imports: [AiInferredAnswerBadgeComponent, HlmSeparator],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid gap-3' },
  template: `
    @if (grade()) {
      <hlm-separator />
    }
    <div class="flex flex-wrap items-center gap-3">
      <div role="status">
        @if (grade(); as grade) {
          <h2 class="text-lg">{{ texts().session[grade] }}</h2>
        }
      </div>
      @if (grade()) {
        <app-ai-inferred-answer-badge [source]="answerKeySource()" />
      }
    </div>
    @if (grade()) {
      @if (explanation(); as text) {
        <p class="whitespace-pre-line">{{ text }}</p>
      }
      <ng-content />
    }
  `,
})
export class AnswerExplanationComponent {
  readonly grade = input.required<'right' | 'wrong' | null>();
  readonly explanation = input<string | null>(null);
  readonly answerKeySource = input<string | null>(null);

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
}
