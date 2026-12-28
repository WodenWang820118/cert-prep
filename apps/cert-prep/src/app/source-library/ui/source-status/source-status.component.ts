import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import {
  canRetrySourceProcessing,
  NO_RECOGNIZED_TEXT_MESSAGE,
} from '../../domain';
import type {
  SourceStatusViewModel,
  SourceImportAction,
} from '../../domain';
import { ButtonComponent } from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmBadge, type BadgeVariants } from '@spartan-ng/helm/badge';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';

// Only extraction and recording failures explain themselves. A source that completed
// without text, and a source that became ready again, may still carry an earlier message.
const FAILURE_STATUSES: ReadonlySet<string> = new Set([
  'extraction_failed',
  'transcription_failed',
]);

@Component({
  selector: 'app-source-status',
  imports: [ButtonComponent, HlmAlert, HlmBadge, HlmNativeSelect],
  templateUrl: './source-status.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SourceStatusComponent {
  readonly model = input.required<SourceStatusViewModel>();
  readonly action = output<SourceImportAction>();

  protected readonly readyForReview = computed(() => {
    const source = this.model().source;
    return (
      source !== null &&
      source.status === 'ready' &&
      source.has_text &&
      source.chunks_count > 0
    );
  });

  protected sourceStatusLabel(): string {
    const source = this.model().source;
    if (source === null) {
      return 'No source selected';
    }
    if (this.readyForReview()) {
      return 'Ready to review';
    }
    switch (source.status) {
      case 'processing':
        return 'Preparing source evidence';
      case 'cancel_requested':
        return 'Stopping source preparation';
      case 'canceled':
        return 'Source preparation canceled';
      case 'no_text_detected':
        return NO_RECOGNIZED_TEXT_MESSAGE;
      case 'extraction_failed':
        return 'Source could not be read';
      case 'transcription_failed':
        return 'Recording could not be processed';
      default:
        return 'Source needs attention';
    }
  }

  protected sourceStatusVariant(): BadgeVariants['variant'] {
    switch (this.model().source?.status) {
      case 'processing':
        return 'active';
      case 'extraction_failed':
      case 'transcription_failed':
        return 'attention';
      default:
        return 'plain';
    }
  }

  protected statusGuidance(): string {
    const source = this.model().source;
    if (source === null) {
      return 'Choose a source file to check whether its evidence is ready.';
    }
    if (this.readyForReview()) {
      return 'Source evidence is ready to inspect below. Continue to Questions when you are ready.';
    }
    if (source.status === 'processing' && source.chunks_count > 0) {
      return 'Some source evidence is available below while preparation continues.';
    }
    if (source.status === 'no_text_detected') {
      return 'No questions were generated from this source.';
    }
    if (source.failure_retryable === false) {
      return 'This source could not be prepared for review.';
    }
    return 'Resolve the source issue or retry processing before reviewing evidence.';
  }

  protected sourceWarning(): string | null {
    const source = this.model().source;
    if (
      source?.transcription_warning !== null &&
      source?.transcription_warning !== undefined
    ) {
      return 'Some recording segments need a quick review before practice.';
    }
    if (source?.status === 'ready' && source.extraction_warnings) {
      return 'Check the extracted text before practice.';
    }
    return null;
  }

  protected failureMessage(): string | null {
    const source = this.model().source;
    if (source === null || !FAILURE_STATUSES.has(source.status)) {
      return null;
    }
    return source.failure_message ?? null;
  }

  protected selectSource(sourceId: string): void {
    this.action.emit({ type: 'select-source', sourceId });
  }

  protected cancelProcessing(): void {
    this.action.emit({ type: 'cancel-processing' });
  }

  protected retryProcessing(): void {
    this.action.emit({ type: 'retry-processing' });
  }

  protected retryProgress(): void {
    this.action.emit({ type: 'retry-progress' });
  }

  protected canCancelProcessing(): boolean {
    const status = this.model().source?.status;
    return status === 'processing' || status === 'cancel_requested';
  }

  protected canRetryProcessing(): boolean {
    return canRetrySourceProcessing(this.model().source);
  }
}
