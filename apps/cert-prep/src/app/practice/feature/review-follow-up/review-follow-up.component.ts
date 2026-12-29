import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { CURRENT_LANGUAGE, injectTexts } from '../../../core/domain';
import { ButtonComponent, returnFocusAfter } from '../../../core/ui';
import { ReviewStore, RunningPracticeStore } from '../../data';
import { aiCanExplain, PRACTICE_TEXTS } from '../../domain';
import { AiExplanationComponent } from '../ai-explanation/ai-explanation.component';

/** What a graded question of a review leads to, each only where there is one. */
@Component({
  selector: 'app-review-follow-up',
  imports: [AiExplanationComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid justify-items-start gap-3 empty:hidden' },
  template: `
    @if (explainable(); as attemptId) {
      <app-ai-explanation
        class="w-full"
        [attemptId]="attemptId"
        [contentLanguage]="contentLanguage()"
      />
    }
    @if (review.hasSamePassageQuestion()) {
      <button
        #samePassage
        appButton
        type="button"
        [busy]="operations.isBusyFor('session')"
        (click)="review.addSamePassageQuestion()"
      >
        {{ oneMore() }}
      </button>
    }
  `,
})
export class ReviewFollowUpComponent {
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);

  protected readonly operations = inject(OperationStore);
  protected readonly review = inject(ReviewStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly running = inject(RunningPracticeStore);
  private readonly samePassage = viewChild('samePassage', {
    read: ElementRef<HTMLButtonElement>,
  });

  /** The wrong answer the AI may explain, also after the mistake is cleared. */
  protected readonly explainable = computed(() => {
    const shown = this.running.shownQuestion();
    const miss = shown?.attempt?.review?.last_miss_attempt_id;
    return shown?.question && aiCanExplain(shown.question, this.language())
      ? (miss ?? null)
      : null;
  });

  /** Named by the passage, or by the place that the question cites. */
  protected readonly oneMore = computed(() => {
    const { samePassage, samePage, sameRecordingPart } = this.texts().review;
    if (this.review.isAboutSamePassage()) return samePassage;
    const question = this.running.shownQuestion()?.question;
    return question?.citation_start_ms != null && question.citation_end_ms != null
      ? sameRecordingPart
      : samePage;
  });

  constructor() {
    returnFocusAfter(
      () => this.operations.isBusyFor('session'),
      () => this.samePassage()?.nativeElement,
    );
  }
}
