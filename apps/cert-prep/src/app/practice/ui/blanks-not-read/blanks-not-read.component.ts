import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS } from '../../domain';

/** That the blanks of a question were not read, and where to look them up. */
@Component({
  selector: 'app-blanks-not-read',
  imports: [HlmAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div hlmAlert class="flex-col gap-0">
      <p id="blanks-not-read">{{ texts().blanksNotRead }}</p>
      @if (citation(); as place) {
        <p>{{ place }}</p>
      }
    </div>
  `,
})
export class BlanksNotReadComponent {
  /** The source and the place in it, as far as they are known. */
  readonly citation = input<string | null>(null);

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
}
