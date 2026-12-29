import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { contentLanguage, injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { SourceImportStore } from '../../../source-library/data';
import { ReviewDisplayService, RunningPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';

/** The end of a review: when each question comes back, or that it is done. */
@Component({
  selector: 'app-review-result',
  imports: [RouterLink, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (running.result(); as result) {
      <h1 class="text-2xl focus:outline-none" tabindex="-1">
        {{ texts().result.score(result.correct, result.total) }}
      </h1>
    }
    <ol class="mt-4 mb-6 list-none p-0">
      @for (row of rows(); track $index) {
        <li class="border-t border-border py-3 last:border-b">
          <p class="line-clamp-2 wrap-anywhere" [attr.lang]="row.words.contentLanguage">{{ row.words.text }}</p>
          <p class="mt-1 text-sm text-muted-foreground">{{ row.outcome }}</p>
        </li>
      }
    </ol>
    <a appButton variant="main" routerLink="/mistakes">
      {{ texts().review.backToMistakes }}
    </a>
  `,
})
export class ReviewResultComponent {
  protected readonly running = inject(RunningPracticeStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly display = inject(ReviewDisplayService);
  private readonly sources = inject(SourceImportStore).sources;

  protected readonly rows = computed(() =>
    this.running.answered().map(({ question, attempt }) => {
      const source = this.sources().find(({ id }) => id === question?.source_id);
      return {
        words: question
          ? this.display.questionWords(
              question.question,
              contentLanguage(source?.language_hint),
            )
          : { text: this.texts().session.questionGone, contentLanguage: null },
        outcome: attempt.review
          ? this.texts().review.together(this.display.reviewOutcome(attempt))
          : this.texts().review.noMistake,
      };
    }),
  );
}
