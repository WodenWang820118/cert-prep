import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  viewChild,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { UnfinishedPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';

/**
 * Gives a practice up in two steps, on the start page and while it runs. What
 * stands beside the first step is its content and gives way to the second.
 */
@Component({
  selector: 'app-abandon-practice',
  imports: [ButtonComponent],
  templateUrl: './abandon-practice.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-wrap items-center gap-3' },
})
export class AbandonPracticeComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly unfinished = inject(UnfinishedPracticeStore);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly confirm = viewChild('confirm', {
    read: ElementRef<HTMLButtonElement>,
  });

  constructor() {
    // A question nobody has answered is not waiting on the next visit.
    inject(DestroyRef).onDestroy(() => this.unfinished.cancelAbandon());
    this.returnFocusAfterFailure();
  }

  protected ask(): void {
    this.unfinished.requestAbandon();
    this.focusFirstButton();
  }

  protected keep(): void {
    this.unfinished.cancelAbandon();
    this.focusFirstButton();
  }

  /** The button that was pressed gives way to others: the focus goes to them. */
  private focusFirstButton(): void {
    afterNextRender(
      () => this.element.nativeElement.querySelector('button')?.focus(),
      { injector: this.injector },
    );
  }

  /** A button loses the focus while it is disabled; a failed request ends here. */
  private returnFocusAfterFailure(): void {
    let wasBusy = false;
    afterRenderEffect(() => {
      const isBusy = this.operations.isBusyFor('session');
      if (wasBusy && !isBusy && document.activeElement === document.body) {
        this.confirm()?.nativeElement.focus();
      }
      wasBusy = isBusy;
    });
  }
}
