import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { PracticeStore } from '../../data';
import { PRACTICE_TEXTS, type PracticeSessionMode } from '../../domain';
import { PracticePanelComponent } from '../practice-panel/practice-panel.component';

/** Practice with drawn questions or with a whole source, and the switch between them. */
@Component({
  selector: 'app-practice-page',
  imports: [ButtonComponent, PracticePanelComponent],
  templateUrl: './practice.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class PracticePage {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly mode = signal<PracticeSessionMode>(
    inject(PracticeStore).practiceSession()?.mode === 'full_source'
      ? 'full_source'
      : 'random_draw',
  );
}
