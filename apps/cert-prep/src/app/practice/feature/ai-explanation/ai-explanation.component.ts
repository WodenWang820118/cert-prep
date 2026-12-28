import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent, returnFocusAfter } from '../../../core/ui';
import { AnswerKeyCorrectionStore, WrongAnswerExplanationStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';

/** Asks the AI to explain a mistake, and shows what it wrote. */
@Component({
  selector: 'app-ai-explanation',
  imports: [ButtonComponent, HlmAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid justify-items-start gap-3' },
  template: `
    <button
      #ask
      appButton
      type="button"
      [busy]="explanation().loading"
      [disabled]="corrections.state().saving"
      (click)="explanations.explain(attemptId())"
    >
      {{ explanation().loading ? texts().explaining : texts().explain }}
    </button>
    @if (explanation().error; as error) {
      <p hlmAlert variant="attention" role="alert">{{ error }}</p>
    }
    <div role="status" class="w-full">
      @if (explanation().result; as result) {
        <div class="grid gap-2 rounded-md bg-selected px-4 py-3">
          <h3>{{ texts().aiExplanation }}</h3>
          @if (result.clue; as clue) {
            <p>
              {{ texts().clue }}
              <strong [attr.lang]="contentLanguage()">{{ clue }}</strong>
            </p>
          }
          <p>{{ result.why_correct }}</p>
          <p>{{ texts().nextTime(result.check_next_time) }}</p>
        </div>
      }
    </div>
  `,
})
export class AiExplanationComponent {
  /** The wrong answer that made the question a mistake. */
  readonly attemptId = input.required<string>();
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);

  protected readonly corrections = inject(AnswerKeyCorrectionStore);
  protected readonly explanations = inject(WrongAnswerExplanationStore);
  private readonly allTexts = injectTexts(PRACTICE_TEXTS);
  protected readonly texts = computed(() => this.allTexts().mistakes);
  protected readonly explanation = computed(() =>
    this.explanations.explanationFor(this.attemptId()),
  );
  private readonly ask = viewChild.required('ask', {
    read: ElementRef<HTMLButtonElement>,
  });

  constructor() {
    returnFocusAfter(
      () => this.explanation().loading,
      () => this.ask().nativeElement,
    );
  }
}
