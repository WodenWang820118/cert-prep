import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { injectTexts } from '../../../core/domain';
import { AppIconComponent } from '../../../core/ui';
import { PRACTICE_TEXTS, type ReviewDay } from '../../domain';

/** The three days of a mistake: which are done, when the next one is. */
@Component({
  selector: 'app-review-days',
  imports: [AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol
      class="m-0 grid list-none grid-cols-3 gap-3 p-0"
      [attr.aria-label]="texts().mistakes.reviewDays"
    >
      @for (day of days(); track day.interval) {
        <li
          class="grid content-start gap-1 border-t pt-2"
          [class]="day.state === 'later' ? 'border-border' : 'border-primary'"
          [attr.aria-current]="day.state === 'next' ? 'step' : null"
        >
          <span class="text-sm text-muted-foreground">
            {{ texts().mistakes.interval(day.interval) }}
          </span>
          @switch (day.state) {
            @case ('done') {
              <span class="flex items-center gap-2">
                <app-icon name="lucideCheck" />
                {{ texts().mistakes.done }}
              </span>
            }
            @case ('next') {
              <strong>{{ next() }}</strong>
            }
            @case ('later') {
              <span class="text-muted-foreground">{{ texts().mistakes.later }}</span>
            }
          }
        </li>
      }
    </ol>
  `,
})
export class ReviewDaysComponent {
  readonly days = input.required<readonly ReviewDay[]>();
  /** When the next of them is, in words. */
  readonly next = input.required<string>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
}
