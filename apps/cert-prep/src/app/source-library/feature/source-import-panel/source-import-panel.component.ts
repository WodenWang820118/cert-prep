import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { ProjectStore } from '../../../projects/data';
import {
  ImageCropReviewStore,
  SourceAudioPreviewService,
  SourceLibraryStore,
  SourceProcessingStore,
  SourceTranscriptStore,
  SourceUploadQueueStore,
} from '../../data';
import {
  LANGUAGE_HINTS,
  SOURCE_FILE_ACCEPT,
  SOURCE_LIBRARY_TEXTS,
  type SourceStatusViewModel,
  type SourceEvidenceViewModel,
  type SourceImportAction,
  type SourceUploadQueueViewModel,
} from '../../domain';
import { injectTexts } from '../../../core/domain';
import {
  SourceStatusComponent,
  SourceEvidencePreviewComponent,
  SourceImageCropDialogComponent,
  SourceUploadQueueComponent,
} from '../../ui';

@Component({
  selector: 'app-source-import-panel',
  imports: [
    SourceStatusComponent,
    SourceEvidencePreviewComponent,
    SourceImageCropDialogComponent,
    SourceUploadQueueComponent,
  ],
  providers: [SourceAudioPreviewService, ImageCropReviewStore],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <section class="workbench-panel" [attr.aria-label]="texts().panel">
      <app-source-upload-queue
        [model]="uploadQueueModel()"
        (action)="handleAction($event)"
      />
      <div class="workbench-panel-body">
        <app-source-status
          [model]="sourceStatusModel()"
          (action)="handleAction($event)"
        />
        <app-source-evidence-preview
          [model]="evidenceModel()"
          (action)="handleAction($event)"
        />
        <app-source-image-crop-dialog
          [sourceFile]="crop.image()"
          [position]="crop.position()"
          [total]="crop.total()"
          (action)="handleAction($event)"
        />
      </div>
    </section>
  `,
})
export class SourceImportPanelComponent {
  private readonly audioPreview = inject(SourceAudioPreviewService);
  private readonly uploadQueue = viewChild(SourceUploadQueueComponent);
  private readonly cropDialog = viewChild(SourceImageCropDialogComponent);

  protected readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  protected readonly crop = inject(ImageCropReviewStore);
  private readonly library = inject(SourceLibraryStore);
  private readonly processing = inject(SourceProcessingStore);
  private readonly transcript = inject(SourceTranscriptStore);
  private readonly uploads = inject(SourceUploadQueueStore);

  protected readonly uploadQueueModel = computed<SourceUploadQueueViewModel>(
    () => ({
      accept: SOURCE_FILE_ACCEPT,
      items: this.uploads.items(),
      selectedFileLabel: this.selectedFileLabel(),
      canUpload: this.uploads.canUpload(),
      uploadBusy: this.isUploadBusy(),
      fileSelectionBlocked: this.crop.image() !== null,
      cropImagesBeforeUpload: this.crop.enabled(),
      languageHint: this.uploads.languageHint(),
      languageHints: LANGUAGE_HINTS,
      operationError: this.operations.error(),
    }),
  );

  protected readonly sourceStatusModel =
    computed<SourceStatusViewModel>(() => ({
      sources: this.library.sources(),
      activeSourceId: this.library.activeSourceId(),
      source: this.library.activeSource(),
      streamError: this.processing.streamError(),
      cancelBusy: this.operations.isBusyFor('source-cancel'),
      retryBusy: this.operations.isBusyFor('source-retry'),
    }));

  protected readonly evidenceModel = computed<SourceEvidenceViewModel>(() => ({
    source: this.library.activeSource(),
    chunks: this.library.previewChunks(),
    hiddenChunkCount: this.library.hiddenChunkCount(),
    audio: this.audioPreview.state(),
    transcriptMutationBusy: this.transcript.isBusy(),
  }));

  constructor() {
    effect(() => {
      const projectId = this.projects.selectedProject()?.id ?? null;
      const source = this.library.activeSource();
      this.audioPreview.load(
        projectId,
        source?.source_kind === 'recording' && source.chunks_count > 0
          ? source.id
          : null,
      );
    });
  }

  protected handleAction(action: SourceImportAction): void {
    switch (action.type) {
      case 'choose-files':
        this.chooseFiles(action.files);
        return;
      case 'set-language':
        this.uploads.setLanguageHint(action.value);
        return;
      case 'set-crop-images':
        this.setCropImagesBeforeUpload(action.enabled);
        return;
      case 'upload':
        this.uploads.uploadSources();
        return;
      case 'cancel-upload':
        this.uploads.cancelItem(action.itemId);
        return;
      case 'retry-upload':
        this.uploads.retryItem(action.itemId);
        return;
      case 'add-anyway':
        this.uploads.addAnyway(action.itemId);
        return;
      case 'select-source':
        this.library.selectSource(action.sourceId);
        return;
      case 'cancel-processing':
        this.processing.cancel();
        return;
      case 'retry-processing':
        this.processing.retry();
        return;
      case 'retry-progress':
        this.processing.retryFollowing();
        return;
      case 'retry-audio':
        this.audioPreview.retry();
        return;
      case 'update-transcript':
        this.transcript.updateChunk(action.chunkId, action.text);
        return;
      case 'translate-transcript':
        this.transcript.translateChunk(action.chunkId);
        return;
      case 'translate-stale-transcript':
        this.transcript.translateStaleChunks();
        return;
      case 'show-more-evidence':
        this.library.showMoreChunks();
        return;
      case 'crop-applied':
        this.crop.applyCrop(action.file);
        this.focusAfterDecision();
        return;
      case 'keep-original-image':
        this.crop.keepOriginal();
        this.focusAfterDecision();
        return;
    }
  }

  private selectedFileLabel(): string {
    const items = this.uploads.items();
    return items.length > 1
      ? this.texts().filesSelected(items.length)
      : (items[0]?.file.name ??
          this.library.activeSource()?.filename ??
          this.texts().noFileSelected);
  }

  private chooseFiles(files: readonly File[]): void {
    this.crop.chooseFiles(files);
    if (this.crop.image() !== null) {
      this.cropDialog()?.focusReviewStatus();
    }
  }

  /** To the next image, or back to where the files were chosen. */
  private focusAfterDecision(): void {
    if (this.crop.image() !== null) {
      this.cropDialog()?.focusReviewStatus();
    } else {
      queueMicrotask(() => this.uploadQueue()?.focusChooseFiles());
    }
  }

  private setCropImagesBeforeUpload(enabled: boolean): void {
    if (!this.isUploadBusy()) {
      this.crop.setEnabled(enabled);
    }
  }

  private isUploadBusy(): boolean {
    return (
      this.crop.image() !== null ||
      this.uploads.isUploading() ||
      this.operations.isBusyFor('upload')
    );
  }
}
