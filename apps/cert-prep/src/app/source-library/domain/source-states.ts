import type { SourceRead } from '../../core/domain';
import type { SourceUploadItem } from './source-import.contracts';

export function isBeingProcessed(source: SourceRead | null): boolean {
  return ['processing', 'cancel_requested'].includes(source?.status ?? '');
}

export function isBeingUploaded(item: SourceUploadItem): boolean {
  return ['uploading', 'cancel_requested'].includes(item.status);
}

/** It waits, or the service did not take it: the button for all sends it. */
export function isUploadUnsent(item: SourceUploadItem): boolean {
  return ['queued', 'failed'].includes(item.status);
}

export function hasUploadFailed(item: SourceUploadItem): boolean {
  return ['failed', 'status_unavailable'].includes(item.status);
}

export function canCancelUpload(item: SourceUploadItem): boolean {
  return (
    ['queued', 'uploading', 'cancel_requested'].includes(item.status) ||
    (item.status === 'uploaded' && isBeingProcessed(item.source))
  );
}

export function canRetryUpload(item: SourceUploadItem): boolean {
  return (
    item.status === 'status_unavailable' ||
    (item.source === null && ['failed', 'canceled'].includes(item.status))
  );
}

/** The fields of a source that decide whether its processing can be tried again. */
export interface RetryableSourceState {
  readonly status: string;
  readonly failure_retryable?: boolean | null;
}

export function canRetrySourceProcessing(
  source: RetryableSourceState | null,
): boolean {
  return (
    source !== null &&
    source.failure_retryable !== false &&
    ['canceled', 'extraction_failed', 'transcription_failed'].includes(
      source.status,
    )
  );
}
