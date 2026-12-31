import { computed, inject, Injectable, signal, untracked } from '@angular/core';
import { map } from 'rxjs';
import { OperationStore, RequestErrorWording } from '../../core/data';
import { injectTexts, type SourceRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  canCancelUpload,
  canRetryUpload,
  hasUploadFailed,
  isBeingProcessed,
  isBeingUploaded,
  isSupportedSourceFile,
  isUploadUnsent,
  PARALLEL_UPLOADS,
  SOURCE_LIBRARY_TEXTS,
  unsupportedFilesText,
  uploadForm,
  uploadOutcome,
  withCurrentSource,
  type LanguageHint,
  type SourceUploadItem,
  type UploadPatch,
  type UploadTransportRun,
} from '../domain';
import { SourceCancellationService } from './source-cancellation.service';
import { SourceLibraryStore } from './source-library.store';
import { SourceProcessingStore } from './source-processing.store';
import { SourceUploadLifecycle } from './source-upload-lifecycle';

/** The files the learner chose, and what the learner has done with them. */
@Injectable({ providedIn: 'root' })
export class SourceUploadQueueStore {
  private readonly cancellation = inject(SourceCancellationService);
  private readonly library = inject(SourceLibraryStore);
  private readonly lifecycle = inject(SourceUploadLifecycle);
  private readonly operations = inject(OperationStore);
  private readonly processing = inject(SourceProcessingStore);
  private readonly projects = inject(ProjectStore);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  /** Another project or another choice makes the uploads of before void. */
  private contextEpoch = 0;
  private itemCounter = 0;
  /** Files to be sent that no run has taken up yet. */
  private readonly requestedItemIds = new Set<string>();

  // Cert Prep is a Japanese study workflow. Keep Japanese as the safe default
  // so the first upload already carries the language needed by OCR/parsing;
  // users can still opt into auto-detection or another supported hint.
  readonly languageHint = signal<LanguageHint>('ja');
  private readonly chosen = signal<SourceUploadItem[]>([]);
  readonly items = computed(() => {
    const sources = this.library.sources();
    return this.chosen().map((item) => withCurrentSource(item, sources));
  });
  readonly isUploading = computed(() => this.items().some(isBeingUploaded));
  readonly canUpload = computed(
    () =>
      this.projects.selectedProject() !== null &&
      this.items().some(isUploadUnsent) &&
      !this.isUploading(),
  );

  constructor() {
    this.lifecycle.configure({
      item: (itemId) => this.items().find(({ id }) => id === itemId),
      current: (projectId, contextEpoch) =>
        this.isCurrentContext(projectId, contextEpoch),
      patch: (itemId, patch) => this.patch(itemId, patch),
      accept: (source, operationId) => this.accept(source, operationId),
      form: (item) => uploadForm(item, this.languageHint()),
    });
  }

  setLanguageHint(value: LanguageHint): void {
    this.languageHint.set(value);
  }

  /** Whether a new choice joins the files of before instead of replacing them. */
  shouldAppendNewSelection(): boolean {
    return (
      this.lifecycle.hasActiveRun() ||
      this.items().some((item) => item.status === 'status_unavailable')
    );
  }

  /** What joins the running uploads is sent without being asked for. */
  chooseFiles(files: readonly File[], append = false): void {
    const items = files
      .filter(isSupportedSourceFile)
      .map((file): SourceUploadItem => ({
        id: `source-upload-${++this.itemCounter}`,
        file,
        status: 'queued',
        source: null,
        error: null,
      }));
    if (append) {
      this.chosen.update((before) => [...before, ...items]);
      this.request(items);
    } else {
      this.voidUploads();
      this.chosen.set(items);
      this.library.showLatestSource();
    }
    this.operations.error.set(null);
    this.operations.errorCode.set(null);
    this.reportUnsupported(
      files.filter((file) => !isSupportedSourceFile(file)),
    );
  }

  uploadSources(): void {
    const unsent = this.items().filter(isUploadUnsent);
    if (
      this.projects.selectedProject() === null ||
      (unsent.length === 0 && !this.lifecycle.hasActiveRun())
    ) {
      this.operations.fail(() => this.texts().messages.chooseProjectAndFiles);
    } else {
      this.request(unsent);
    }
    this.library.reportActivity();
  }

  cancelItem(itemId: string): void {
    const item = this.items().find(({ id }) => id === itemId);
    if (
      this.projects.selectedProject() === null ||
      item === undefined ||
      !canCancelUpload(item)
    ) {
      return;
    }
    if (item.status === 'uploaded' && item.source !== null) {
      this.cancelProcessing(item.id, item.source);
    } else {
      this.lifecycle.cancel(item.id);
    }
  }

  /** Sends a file although the project has a source of the same content. */
  addAnyway(itemId: string): void {
    const item = this.items().find(({ id }) => id === itemId);
    if (item?.status === 'already_added') {
      this.patch(itemId, { allowSameFile: true, existing: null });
      this.request([item]);
    }
  }

  retryItem(itemId: string): void {
    const projectId = this.projects.selectedProject()?.id;
    const item = this.items().find(({ id }) => id === itemId);
    if (
      projectId === undefined ||
      item === undefined ||
      !canRetryUpload(item)
    ) {
      return;
    }
    if (item.status !== 'status_unavailable') {
      this.request([item]);
      return;
    }
    if (item.source !== null && !this.lifecycle.isTracking(item.id)) {
      this.cancelProcessing(item.id, item.source);
      return;
    }
    const resumed = this.lifecycle.resume(item.id);
    if (resumed?.kind === 'new-run') {
      this.finish(projectId, resumed.run);
    }
  }

  reset(): void {
    this.voidUploads();
    this.chosen.set([]);
  }

  private voidUploads(): void {
    this.contextEpoch += 1;
    this.requestedItemIds.clear();
    this.lifecycle.invalidate();
  }

  private request(items: readonly SourceUploadItem[]): void {
    for (const { id } of items) {
      this.requestedItemIds.add(id);
      this.patch(id, { status: 'queued', error: null });
    }
    this.sendRequested();
  }

  private sendRequested(): void {
    const projectId = this.projects.selectedProject()?.id;
    const itemIds = [...this.requestedItemIds];
    if (projectId === undefined || itemIds.length === 0) {
      return;
    }
    const joinsRun = this.lifecycle.hasActiveRun();
    if (!joinsRun && this.operations.isBusyFor('upload')) {
      // The command of the last run is being closed; then these are sent.
      return;
    }
    this.requestedItemIds.clear();
    const run = this.lifecycle.begin(
      projectId,
      this.contextEpoch,
      itemIds,
      PARALLEL_UPLOADS,
    );
    if (!joinsRun) {
      this.finish(projectId, run);
    }
  }

  private finish(projectId: string, run: UploadTransportRun): void {
    const isCurrent = () => this.isCurrentContext(projectId, run.contextEpoch);
    this.operations
      .run(
        'upload',
        (sources) => uploadOutcome(this.items(), run.itemIds, sources.length),
        () => run.done.pipe(map(() => [...run.sources])),
        isCurrent,
      )
      .subscribe((sources) => {
        if (isCurrent()) {
          this.showOutcome(projectId, sources ?? []);
        }
        // The command reports its end inside an effect, and the next one makes one.
        untracked(() => this.sendRequested());
      });
  }

  private showOutcome(
    projectId: string,
    accepted: readonly SourceRead[],
  ): void {
    const latest = accepted[accepted.length - 1];
    if (latest !== undefined) {
      this.library.setActiveSourceId(latest.id);
      this.processing.refreshSource(projectId, latest.id);
    }
    const failedCount = this.items().filter(hasUploadFailed).length;
    if (failedCount > 0) {
      this.operations.fail(() =>
        this.texts().messages.uploadsFailed(failedCount),
      );
    }
  }

  private accept(source: SourceRead, operationId: string): void {
    this.library.addSource(source);
    if (isBeingProcessed(source)) {
      this.processing.follow(source.project_id, source.id, operationId);
    }
  }

  private cancelProcessing(itemId: string, source: SourceRead): void {
    this.patch(itemId, { status: 'cancel_requested', error: null });
    this.cancellation.cancel(source).subscribe({
      complete: () => this.patch(itemId, { status: 'uploaded' }),
      error: (error: unknown) =>
        this.patch(itemId, {
          status: 'status_unavailable',
          error: this.requestErrors.message(
            error,
            () => this.texts().messages.cancelStatusUnavailable,
          ),
        }),
    });
  }

  private patch(itemId: string, patch: UploadPatch): boolean {
    this.chosen.update((items) =>
      items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    );
    if (patch.status !== undefined && patch.status !== 'queued') {
      this.requestedItemIds.delete(itemId);
    }
    return this.items().some(({ id }) => id === itemId);
  }

  private isCurrentContext(projectId: string, contextEpoch: number): boolean {
    return (
      this.contextEpoch === contextEpoch &&
      this.projects.selectedProject()?.id === projectId
    );
  }

  private reportUnsupported(files: readonly File[]): void {
    if (files.length === 0) {
      return;
    }
    this.operations.fail(() =>
      unsupportedFilesText(this.texts().messages, files),
    );
  }
}
