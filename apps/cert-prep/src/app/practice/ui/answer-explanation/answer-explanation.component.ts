import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmSeparator } from '@spartan-ng/helm/separator';
import { injectTexts } from '../../../core/domain';
import { AiInferredAnswerBadgeComponent } from '../../../core/ui';
import { PRACTICE_TEXTS } from '../../domain';

/**
 * What follows an answer: the grade and what it did to the review, both said to
 * a screen reader, the mark of an inferred answer, and as content the wrong
 * answer of last time, the quote of the source, the explanation, and what can
 * be done next. It is on the page before the grade, so that the grade is
 * announced.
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
          @for (sentence of reviewOutcome(); track $index) {
            <p>{{ sentence }}</p>
          }
        }
      </div>
      @if (grade()) {
        <app-ai-inferred-answer-badge [source]="answerKeySource()" />
      }
    </div>
    @if (grade()) {
      <ng-content select="app-answer-comparison" />
      <ng-content select="app-source-quote" />
      <ng-content select="app-rationale" />
      <ng-content />
    }
  `,
})
export class AnswerExplanationComponent {
  readonly grade = input.required<'right' | 'wrong' | null>();
  readonly answerKeySource = input<string | null>(null);
  /** In a review: what the answer did to it, and when the review goes on. */
  readonly reviewOutcome = input<readonly string[]>([]);

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
}
