import type { ChunkRead, SourceRead } from '../../core/domain';
import type {
  LanguageHint,
  SourceUploadItem,
} from './source-import.contracts';

export type SourceImportAction =
  | { readonly type: 'choose-files'; readonly files: readonly File[] }
  | { readonly type: 'set-language'; readonly value: LanguageHint }
  | { readonly type: 'set-crop-images'; readonly enabled: boolean }
  | { readonly type: 'upload' }
  | { readonly type: 'cancel-upload'; readonly itemId: string }
  | { readonly type: 'retry-upload'; readonly itemId: string }
  | { readonly type: 'add-anyway'; readonly itemId: string }
  | { readonly type: 'select-source'; readonly sourceId: string }
  | { readonly type: 'cancel-processing' }
  | { readonly type: 'retry-processing' }
  | { readonly type: 'retry-progress' }
  | { readonly type: 'retry-audio' }
  | { readonly type: 'update-transcript'; readonly chunkId: string; readonly text: string }
  | { readonly type: 'translate-transcript'; readonly chunkId: string }
  | { readonly type: 'translate-stale-transcript' }
  | { readonly type: 'show-more-evidence' }
  | { readonly type: 'crop-applied'; readonly file: File }
  | { readonly type: 'keep-original-image' };

export interface SourceUploadQueueViewModel {
  readonly accept: string;
  readonly items: readonly SourceUploadItem[];
  readonly selectedFileLabel: string;
  readonly canUpload: boolean;
  readonly uploadBusy: boolean;
  readonly fileSelectionBlocked: boolean;
  readonly cropImagesBeforeUpload: boolean;
  readonly languageHint: LanguageHint;
  readonly languageHints: readonly LanguageHint[];
  readonly operationError: string | null;
}

export interface SourceStatusViewModel {
  readonly sources: readonly SourceRead[];
  readonly activeSourceId: string | null;
  readonly source: SourceRead | null;
  readonly streamError: string | null;
  readonly cancelBusy: boolean;
  readonly retryBusy: boolean;
}

export interface SourceAudioPreviewViewModel {
  readonly url: string | null;
  readonly loading: boolean;
  readonly error: string | null;
}

export interface SourceEvidenceViewModel {
  readonly source: SourceRead | null;
  readonly chunks: readonly ChunkRead[];
  readonly hiddenChunkCount: number;
  readonly audio: SourceAudioPreviewViewModel;
  readonly transcriptMutationBusy: boolean;
}
