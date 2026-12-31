import {
  requestErrorCode,
  requestErrorDetails,
  type SourceRead,
} from '../../core/domain';
import type {
  ExistingSource,
  SourceUploadItem,
  SourceUploadStatus,
} from './source-import.contracts';

export function isBeingProcessed(source: SourceRead | null): boolean {
  return ['processing', 'cancel_requested'].includes(source?.status ?? '');
}

/** The transcript of a recording is there; its translations are being made. */
export function isBeingTranslated(source: SourceRead): boolean {
  return (
    source.status === 'processing' &&
    source.transcription_status === 'succeeded'
  );
}

/** The file with its source as it is now; once the service has it, that says the state. */
export function withCurrentSource(
  item: SourceUploadItem,
  sources: readonly SourceRead[],
): SourceUploadItem {
  if (item.source === null) {
    return item;
  }
  const source = sources.find(({ id }) => id === item.source?.id) ?? item.source;
  if (item.status === 'status_unavailable' && !isBeingProcessed(source)) {
    return { ...item, source, status: statusOfAccepted(source), error: null };
  }
  const isSettled = ['uploaded', 'canceled'].includes(item.status);
  return {
    ...item,
    source,
    status: isSettled ? statusOfAccepted(source) : item.status,
  };
}

function statusOfAccepted({ status }: SourceRead): SourceUploadStatus {
  return status === 'canceled' || status === 'cancel_requested'
    ? status
    : 'uploaded';
}

/** Once the service has the file, a cancellation is about its processing. */
export function isBeingUploaded(item: SourceUploadItem): boolean {
  return (
    item.status === 'uploading' ||
    (item.status === 'cancel_requested' && item.source === null)
  );
}

/** It waits, or the service did not take it: the button for all sends it. */
export function isUploadUnsent(item: SourceUploadItem): boolean {
  return ['queued', 'failed'].includes(item.status);
}

/** The source that the service names when it refuses a file the project has already. */
export function existingSourceOf(error: unknown): ExistingSource | null {
  const { source_id: id, filename } = requestErrorDetails(error);
  return requestErrorCode(error) === 'source_already_added' &&
    typeof id === 'string' &&
    typeof filename === 'string'
    ? { id, filename }
    : null;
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
