import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
} from '@angular/core';
import { HlmCollapsibleImports } from '@spartan-ng/helm/collapsible';
import { injectTexts, type QuestionRead } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { isWrittenByModel, PRACTICE_TEXTS } from '../../domain';

/**
 * The explanation stored with a question. The words of the dictionary or the
 * learner stand open. What the model wrote may be wrong, so it says so and is
 * folded until the learner opens it, anew for each question.
 */
@Component({
  selector: 'app-rationale',
  imports: [ButtonComponent, HlmCollapsibleImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (rationale(); as text) {
      @if (folded()) {
        <div hlmCollapsible [(expanded)]="expanded">
          <button appButton hlmCollapsibleTrigger icon="lucideChevronDown">
            {{ texts().session.writtenByModel }}
          </button>
          <p hlmCollapsibleContent class="mt-3 whitespace-pre-line">{{ text }}</p>
        </div>
      } @else {
        <p class="whitespace-pre-line">{{ text }}</p>
      }
    }
  `,
})
export class RationaleComponent {
  readonly questionId = input.required<string>();
  readonly rationale = input.required<string | null>();
  readonly origin = input.required<QuestionRead['rationale_origin']>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly folded = computed(() => isWrittenByModel(this.origin()));
  protected readonly expanded = linkedSignal({
    source: this.questionId,
    computation: () => false,
  });
}
