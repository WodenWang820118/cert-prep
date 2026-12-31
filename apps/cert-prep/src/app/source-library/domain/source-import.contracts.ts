import type { SourceRead } from '../../core/domain';
import type { Message } from '../../core/domain';
import type { Observable, Subscription } from 'rxjs';

/**
 * Optional OCR/parser language hint sent with an uploaded source file.
 */
export type LanguageHint =
  'auto' | 'ja' | 'zh-Hant' | 'zh-Hans' | 'en' | 'mixed';

export type SourceUploadStatus =
  | 'queued'
  | 'uploading'
  | 'cancel_requested'
  | 'canceled'
  | 'status_unavailable'
  | 'uploaded'
  | 'already_added'
  | 'failed';

/** The source of the project that has the content of a chosen file. */
export interface ExistingSource {
  readonly id: string;
  readonly filename: string;
}

export interface SourceUploadItem {
  readonly id: string;
  readonly file: File;
  readonly status: SourceUploadStatus;
  readonly source: SourceRead | null;
  readonly error: Message | null;
  /** Set as long as the file is `already_added`. */
  readonly existing?: ExistingSource | null;
  /** The learner knows of the existing source and wants the file all the same. */
  readonly allowSameFile?: boolean;
}

/**
 * One source activity in a project: the learner uploaded or selected
 * a source (re-selecting the same one included), or a source became
 * active. Every activity is a new object, so a reader sees each one even when
 * the active source did not change.
 */
export interface SourceActivity {
  readonly projectId: string;
}

export type UploadPatch = Partial<Omit<SourceUploadItem, 'id' | 'file'>>;
export type TerminalUploadStatus = Extract<
  SourceUploadStatus,
  'uploaded' | 'already_added' | 'failed' | 'canceled'
>;
/** What has become of an upload, as far as the service says it. */
export type UploadReport =
  | { readonly kind: 'accepted'; readonly source: SourceRead }
  | {
      readonly kind: 'canceling' | 'canceled';
      readonly source: SourceRead | null;
    }
  | {
      readonly kind: 'failed';
      readonly source: SourceRead | null;
      readonly error: Message;
    }
  | { readonly kind: 'already-added'; readonly existing: ExistingSource }
  | { readonly kind: 'unknown' };

export interface UploadTransportRun {
  readonly projectId: string;
  readonly contextEpoch: number;
  readonly itemIds: string[];
  readonly sources: SourceRead[];
  readonly done: Observable<void>;
}

export type UploadResumeResult =
  | { readonly kind: 'current-run' }
  | { readonly kind: 'new-run'; readonly run: UploadTransportRun };

export interface SourceUploadLifecycleHooks {
  readonly item: (itemId: string) => SourceUploadItem | undefined;
  readonly current: (projectId: string, contextEpoch: number) => boolean;
  readonly patch: (itemId: string, patch: UploadPatch) => boolean;
  readonly accept: (source: SourceRead, operationId: string) => void;
  /** What is sent, as it is when the turn of the file comes. */
  readonly form: (item: SourceUploadItem) => FormData;
}

export interface MutableUploadRun extends UploadTransportRun {
  readonly concurrency: number;
  readonly doneSubject: import('rxjs').ReplaySubject<void>;
  queuedItemIds: string[];
  queuedReconciliationItemIds: string[];
  activeCount: number;
}

export interface UploadAttempt {
  readonly itemId: string;
  readonly operationId: string;
  readonly controller: AbortController;
  readonly actions: import('rxjs').Subject<() => Observable<UploadReport>>;
  readonly actionSubscription: Subscription;
  cancellationSubscription: Subscription | null;
  run: MutableUploadRun;
  sourceId: string | null;
  source: SourceRead | null;
  cancelRequested: boolean;
  slotHeld: boolean;
}

export interface DetachedTombstone {
  readonly key: string;
  readonly projectId: string;
  readonly operationId: string;
  subscription: Subscription | null;
}
