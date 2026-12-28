import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { PracticeStore, UnfinishedPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';

/** The practice that was left open: continue it, or give it up. */
@Component({
  selector: 'app-unfinished-practice',
  imports: [ButtonComponent],
  templateUrl: './unfinished-practice.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class UnfinishedPracticeComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly practice = inject(PracticeStore);
  protected readonly unfinished = inject(UnfinishedPracticeStore);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected askAbandon(): void {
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
}
