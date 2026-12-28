import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { CORE_TEXTS, injectTexts } from '../domain';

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
        [attr.aria-description]="texts().aiInferredAnswerDescription"
      >
        {{ texts().aiInferredAnswer }}
      </span>
    }
  `,
})
export class AiInferredAnswerBadgeComponent {
  readonly source = input<string | null | undefined>(null);
  protected readonly texts = injectTexts(CORE_TEXTS);
}
