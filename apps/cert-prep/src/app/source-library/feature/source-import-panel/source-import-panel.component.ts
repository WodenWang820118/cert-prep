import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import { ProjectStore } from '../../../projects/data';
import { SourceAudioPreviewService, SourceImportStore } from '../../data';
import {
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
  SourceImageCropService,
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
  providers: [SourceAudioPreviewService],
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
          [sourceFile]="cropSourceFile()"
          [position]="cropPosition()"
          [total]="cropTotal()"
          (action)="handleAction($event)"
        />
      </div>
    </section>
  `,
})
export class SourceImportPanelComponent {
  private readonly cropService = inject(SourceImageCropService);
  private readonly audioPreview = inject(SourceAudioPreviewService);
  private readonly uploadQueue = viewChild(SourceUploadQueueComponent);
  private readonly cropDialog = viewChild(SourceImageCropDialogComponent);

  protected readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly projects = inject(ProjectStore);
  protected readonly sourceImport = inject(SourceImportStore);
  protected readonly cropImagesBeforeUpload = signal(false);
  protected readonly cropSourceFile = signal<File | null>(null);
  protected readonly cropPosition = signal(0);
  protected readonly cropTotal = signal(0);

  protected readonly uploadQueueModel = computed<SourceUploadQueueViewModel>(
    () => ({
      accept: this.sourceImport.sourceFileAccept,
      items: this.sourceImport.uploadItems(),
      selectedFileLabel: this.sourceImport.selectedFileLabel(),
      canUpload: this.sourceImport.canUpload(),
      uploadBusy: this.isUploadBusy(),
      fileSelectionBlocked: this.cropSourceFile() !== null,
      cropImagesBeforeUpload: this.cropImagesBeforeUpload(),
      languageHint: this.sourceImport.languageHint(),
      languageHints: this.sourceImport.languageHints,
      operationError: this.operations.error(),
    }),
  );

  protected readonly sourceStatusModel =
    computed<SourceStatusViewModel>(() => ({
      sources: this.sourceImport.sources(),
      activeSourceId: this.sourceImport.activeSourceId(),
      source: this.sourceImport.activeSource(),
      streamError: this.sourceImport.streamError(),
      cancelBusy: this.operations.isBusyFor('source-cancel'),
      retryBusy: this.operations.isBusyFor('source-retry'),
    }));

  protected readonly evidenceModel = computed<SourceEvidenceViewModel>(() => ({
    source: this.sourceImport.activeSource(),
    chunks: this.sourceImport.previewChunks(),
    hiddenChunkCount: this.sourceImport.hiddenChunkCount(),
    audio: this.audioPreview.state(),
    transcriptMutationBusy: this.sourceImport.isTranscriptMutationBusy(),
  }));

  private pendingSelectedFiles: File[] = [];
  private pendingCropIndexes: number[] = [];
  private pendingCropCursor = 0;
  private pendingSelectionAppendIntent = false;
  private pendingSelectionAutoUploadIntent = false;

  constructor() {
    effect(() => {
      const projectId = this.projects.selectedProject()?.id ?? null;
      const source = this.sourceImport.activeSource();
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
        this.sourceImport.setLanguageHint(action.value);
        return;
      case 'set-crop-images':
        this.setCropImagesBeforeUpload(action.enabled);
        return;
      case 'upload':
        this.sourceImport.uploadSources();
        return;
      case 'cancel-upload':
        this.sourceImport.cancelUploadItem(action.itemId);
        return;
      case 'retry-upload':
        this.sourceImport.retryUploadItem(action.itemId);
        return;
      case 'select-source':
        this.sourceImport.selectSource(action.sourceId);
        return;
      case 'cancel-processing':
        this.sourceImport.cancelActiveSourceProcessing();
        return;
      case 'retry-processing':
        this.sourceImport.retryActiveSourceProcessing();
        return;
      case 'retry-progress':
        this.sourceImport.retrySourceStream();
        return;
      case 'retry-audio':
        this.audioPreview.retry();
        return;
      case 'update-transcript':
        this.sourceImport.updateTranscriptChunk(action.chunkId, action.text);
        return;
      case 'translate-transcript':
        this.sourceImport.translateTranscriptChunk(action.chunkId);
        return;
      case 'translate-stale-transcript':
        this.sourceImport.translateStaleTranscriptChunks();
        return;
      case 'show-more-evidence':
        this.sourceImport.showMoreChunks();
        return;
      case 'crop-applied':
        this.applyCroppedImage(action.file);
        return;
      case 'keep-original-image':
        this.keepOriginalImage();
        return;
    }
  }

  private chooseFiles(files: readonly File[]): void {
    if (this.cropSourceFile() !== null) {
      return;
    }
    const appendSelection = this.sourceImport.shouldAppendNewSelection();
    const selectionOptions = {
      append: appendSelection,
      autoUpload: appendSelection,
    };
    if (
      !this.cropImagesBeforeUpload() ||
      !files.some((file) => this.cropService.isCroppableImageFile(file))
    ) {
      this.sourceImport.chooseFiles(files, selectionOptions);
      return;
    }

    this.pendingSelectionAppendIntent = appendSelection;
    this.pendingSelectionAutoUploadIntent = appendSelection;
    this.pendingSelectedFiles = [...files];
    this.pendingCropIndexes = files.flatMap((file, index) =>
      this.cropService.isCroppableImageFile(file) ? [index] : [],
    );
    this.pendingCropCursor = 0;
    this.cropTotal.set(this.pendingCropIndexes.length);
    this.openCurrentCrop();
  }

  private setCropImagesBeforeUpload(enabled: boolean): void {
    if (!this.isUploadBusy()) {
      this.cropImagesBeforeUpload.set(enabled);
    }
  }

  private applyCroppedImage(file: File): void {
    const fileIndex = this.pendingCropIndexes[this.pendingCropCursor];
    if (fileIndex === undefined) {
      return;
    }
    this.pendingSelectedFiles[fileIndex] = file;
    this.advanceCropReview();
  }

  private keepOriginalImage(): void {
    if (this.pendingCropIndexes[this.pendingCropCursor] !== undefined) {
      this.advanceCropReview();
    }
  }

  private isUploadBusy(): boolean {
    return (
      this.cropSourceFile() !== null ||
      this.sourceImport.isUploading() ||
      this.operations.isBusyFor('upload')
    );
  }

  private openCurrentCrop(): void {
    const fileIndex = this.pendingCropIndexes[this.pendingCropCursor];
    const file =
      fileIndex === undefined ? undefined : this.pendingSelectedFiles[fileIndex];
    if (file === undefined) {
      this.commitPendingFileSelection();
      return;
    }

    this.cropPosition.set(this.pendingCropCursor + 1);
    this.cropSourceFile.set(file);
    this.cropDialog()?.focusReviewStatus();
  }

  private advanceCropReview(): void {
    this.pendingCropCursor += 1;
    this.openCurrentCrop();
  }

  private commitPendingFileSelection(): void {
    const files = [...this.pendingSelectedFiles];
    const appendSelection = this.pendingSelectionAppendIntent;
    const autoUpload = this.pendingSelectionAutoUploadIntent;
    this.cropSourceFile.set(null);
    this.cropPosition.set(0);
    this.cropTotal.set(0);
    this.pendingSelectedFiles = [];
    this.pendingCropIndexes = [];
    this.pendingCropCursor = 0;
    this.pendingSelectionAppendIntent = false;
    this.pendingSelectionAutoUploadIntent = false;
    this.sourceImport.chooseFiles(files, {
      append: appendSelection,
      autoUpload,
    });
    queueMicrotask(() => this.uploadQueue()?.focusChooseFiles());
  }
}
