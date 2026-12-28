import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { ReviewStore, RunningPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';

/** Takes one wrong choice away before the answer, and says what that costs. */
@Component({
  selector: 'app-choice-removal',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mt-4 flex flex-wrap items-center gap-3' },
  template: `
    @if (review.canRemoveChoice()) {
      <button
        appButton
        type="button"
        aria-describedby="removal-warning"
        [disabled]="operations.isBusyFor('attempt')"
        (click)="remove()"
      >
        {{ texts().removeChoice }}
      </button>
      <p id="removal-warning" class="text-muted-foreground">
        {{ texts().removalWarning }}
      </p>
    }
    <p role="status" class="empty:hidden">{{ running.removedChoice() === null ? '' : texts().choiceRemoved }}</p>
  `,
})
export class ChoiceRemovalComponent {
  /** The button is gone: the focus has to go to the choices that are left. */
  readonly removed = output<void>();

  protected readonly operations = inject(OperationStore);
  protected readonly review = inject(ReviewStore);
  protected readonly running = inject(RunningPracticeStore);
  private readonly allTexts = injectTexts(PRACTICE_TEXTS);
  protected readonly texts = computed(() => this.allTexts().review);

  protected remove(): void {
    this.review.removeChoice();
    this.removed.emit();
  }
}
