
export const DEFAULT_UPLOAD_BATCH_SIZE = 2;
export const MIN_UPLOAD_BATCH_SIZE = 1;
export const MAX_UPLOAD_BATCH_SIZE = 4;

export const SOURCE_FILE_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,application/pdf,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/mp4';
export const SUPPORTED_SOURCE_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
]);
export const SUPPORTED_SOURCE_FILE_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.mp3',
  '.wav',
  '.m4a',
] as const;
export const FINAL_SOURCE_STATUSES = new Set([
  'ready',
  'no_text_detected',
  'extraction_failed',
  'transcription_failed',
  'canceled',
]);

/**
 * What a source whose capture completed without text says (Capture 0.12.0):
 * the Workbench's own wording, kept here so the eagerly loaded source library
 * does not load the Workbench package.
 */
export const NO_RECOGNIZED_TEXT_MESSAGE = '沒有辨識到文字。';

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
    ['canceled', 'extraction_failed', 'transcription_failed'].includes(source.status)
  );
}

export const TRANSCRIPT_MUTATION_ACTIONS = [
  'transcript-edit',
  'transcript-translate',
  'transcript-translate-all',
] as const;

export const INITIAL_CHUNK_PREVIEW_LIMIT = 6;
export const CHUNK_PREVIEW_STEP = 6;
