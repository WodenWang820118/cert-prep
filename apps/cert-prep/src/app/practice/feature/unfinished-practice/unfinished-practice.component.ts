import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { PracticeStore, UnfinishedPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';
import { AbandonPracticeComponent } from '../abandon-practice/abandon-practice.component';

/** The practice that was left open: continue it, or give it up. */
@Component({
  selector: 'app-unfinished-practice',
  imports: [AbandonPracticeComponent, ButtonComponent],
  templateUrl: './unfinished-practice.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class UnfinishedPracticeComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly practice = inject(PracticeStore);
  protected readonly unfinished = inject(UnfinishedPracticeStore);
}
