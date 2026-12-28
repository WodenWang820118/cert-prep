import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { namedSourceLanguage } from '../../domain';
import type {
  SourceImportAction,
  SourceUploadQueueViewModel,
} from '../../domain';
import { AppIconComponent, ButtonComponent } from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmBadge, type BadgeVariants } from '@spartan-ng/helm/badge';
import { buttonVariants } from '@spartan-ng/helm/button';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { HlmSwitch } from '@spartan-ng/helm/switch';

@Component({
  selector: 'app-source-upload-queue',
  imports: [FormsModule, AppIconComponent, ButtonComponent, HlmAlert, HlmBadge, HlmNativeSelect, HlmSwitch],
  templateUrl: './source-upload-queue.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SourceUploadQueueComponent {
  readonly model = input.required<SourceUploadQueueViewModel>();
  readonly action = output<SourceImportAction>();

  private readonly chooseFilesControl =
    viewChild<ElementRef<HTMLLabelElement>>('chooseFilesControl');
  /** The file input's label looks like a button; it cannot be one. */
  protected readonly chooseFilesClass = `${buttonVariants()} aria-disabled:cursor-not-allowed aria-disabled:border-border aria-disabled:bg-muted aria-disabled:text-muted-foreground`;

  focusChooseFiles(): void {
    this.chooseFilesControl()?.nativeElement.focus();
  }

  protected chooseFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.action.emit({ type: 'choose-files', files });
  }

  protected setCropImagesBeforeUpload(enabled: boolean): void {
    this.action.emit({ type: 'set-crop-images', enabled });
  }

  protected setLanguage(value: string): void {
    const language = this.model().languageHints.find(
      (candidate) => candidate === value,
    );
    if (language !== undefined) {
      this.action.emit({ type: 'set-language', value: language });
    }
  }

  protected languageLabel(language: string): string {
    return language === 'mixed'
      ? 'Mixed languages'
      : (namedSourceLanguage(language) ?? 'Auto-detect');
  }

  protected upload(): void {
    this.action.emit({ type: 'upload' });
  }

  protected cancelUpload(itemId: string): void {
    this.action.emit({ type: 'cancel-upload', itemId });
  }

  protected retryUpload(itemId: string): void {
    this.action.emit({ type: 'retry-upload', itemId });
  }

  protected uploadStatusLabel(status: string): string {
    switch (status) {
      case 'queued':
        return 'Waiting to upload';
      case 'uploading':
        return 'Uploading';
      case 'uploaded':
        return 'Uploaded';
      case 'cancel_requested':
        return 'Canceling';
      case 'canceled':
        return 'Canceled';
      case 'status_unavailable':
        return 'Needs retry';
      default:
        return 'Upload failed';
    }
  }

  protected uploadStatusVariant(status: string): BadgeVariants['variant'] {
    switch (status) {
      case 'uploading':
        return 'active';
      case 'failed':
      case 'status_unavailable':
        return 'attention';
      default:
        return 'plain';
    }
  }

  protected canCancel(item: SourceUploadQueueViewModel['items'][number]): boolean {
    return (
      ['queued', 'uploading', 'cancel_requested'].includes(item.status) ||
      (item.status === 'uploaded' &&
        ['processing', 'cancel_requested'].includes(item.source?.status ?? ''))
    );
  }

  protected canRetry(item: SourceUploadQueueViewModel['items'][number]): boolean {
    return (
      item.status === 'status_unavailable' ||
      (item.source === null && ['failed', 'canceled'].includes(item.status))
    );
  }
}
