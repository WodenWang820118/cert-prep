import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';

const AI_INFERRED_ANSWER_DESCRIPTION =
  'The answer was inferred automatically, by the local AI model or a dictionary rule, and has not been confirmed. Check it against the source.';

/** Marks an answer key the local model inferred and nobody has confirmed. */
@Component({
  selector: 'app-ai-inferred-answer-badge',
  imports: [HlmBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (source() === 'ai_inferred') {
      <span
        hlmBadge
        data-testid="ai-inferred-answer"
        [attr.aria-description]="description"
      >
        System-inferred answer
      </span>
    }
  `,
})
export class AiInferredAnswerBadgeComponent {
  readonly source = input<string | null | undefined>(null);
  protected readonly description = AI_INFERRED_ANSWER_DESCRIPTION;
}
