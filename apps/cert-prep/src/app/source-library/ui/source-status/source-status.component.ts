import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import {
  canRetrySourceProcessing,
  SOURCE_LIBRARY_TEXTS,
} from '../../domain';
import type {
  SourceStatusViewModel,
  SourceImportAction,
} from '../../domain';
import { injectTexts } from '../../../core/domain';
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
  host: { class: 'grid gap-4' },
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SourceStatusComponent {
  readonly model = input.required<SourceStatusViewModel>();
  readonly action = output<SourceImportAction>();
  protected readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);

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
      return this.texts().status.none;
    }
    if (this.readyForReview()) {
      return this.texts().status.readyToReview;
    }
    switch (source.status) {
      case 'processing':
        return this.texts().status.processing;
      case 'cancel_requested':
        return this.texts().status.stopping;
      case 'canceled':
        return this.texts().status.canceled;
      case 'no_text_detected':
        return this.texts().status.noText;
      case 'extraction_failed':
        return this.texts().status.unreadable;
      case 'transcription_failed':
        return this.texts().status.recordingFailed;
      default:
        return this.texts().status.attention;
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
      return this.texts().status.chooseFile;
    }
    if (this.readyForReview()) {
      return this.texts().status.readyDetail;
    }
    if (source.status === 'processing' && source.chunks_count > 0) {
      return this.texts().status.partlyReady;
    }
    if (source.status === 'no_text_detected') {
      return this.texts().status.noQuestions;
    }
    if (source.failure_retryable === false) {
      return this.texts().status.notPrepared;
    }
    return this.texts().status.resolveIssue;
  }

  protected sourceWarning(): string | null {
    const source = this.model().source;
    if (
      source?.transcription_warning !== null &&
      source?.transcription_warning !== undefined
    ) {
      return this.texts().status.checkRecording;
    }
    if (source?.status === 'ready' && source.extraction_warnings) {
      return this.texts().status.checkText;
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
