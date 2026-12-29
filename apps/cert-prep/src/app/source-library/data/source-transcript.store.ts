import { computed, inject, Injectable } from '@angular/core';
import { from, type Observable } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import type { ChunkRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import { TRANSCRIPT_MUTATION_ACTIONS } from '../domain';
import { SourceLibraryStore } from './source-library.store';

/** Corrects and translates the transcript of the active recording. */
@Injectable({ providedIn: 'root' })
export class SourceTranscriptStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly library = inject(SourceLibraryStore);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);

  /** One change at a time, so that none is made to a text on its way out. */
  readonly isBusy = computed(() =>
    this.operations.isBusyFor(TRANSCRIPT_MUTATION_ACTIONS),
  );

  updateChunk(chunkId: string, text: string): void {
    this.change(
      'transcript-edit',
      'Transcript saved',
      (projectId, sourceId, signal) =>
        this.api.updateSourceChunk(
          projectId,
          sourceId,
          chunkId,
          { text },
          { signal },
        ),
      (updated) => [updated],
    );
  }

  translateChunk(chunkId: string): void {
    this.change(
      'transcript-translate',
      'Traditional Chinese translation updated',
      (projectId, sourceId, signal) =>
        this.api.translateSourceChunk(projectId, sourceId, chunkId, { signal }),
      (translated) => [translated],
    );
  }

  translateStaleChunks(): void {
    this.change(
      'transcript-translate-all',
      'Stale translations updated',
      (projectId, sourceId, signal) =>
        this.api.translateSourceStaleChunks(projectId, sourceId, { signal }),
      ({ items }) => items,
    );
  }

  private change<T>(
    action: (typeof TRANSCRIPT_MUTATION_ACTIONS)[number],
    successMessage: string,
    request: (
      projectId: string,
      sourceId: string,
      signal: AbortSignal,
    ) => Observable<T>,
    changedChunks: (result: T) => readonly ChunkRead[],
  ): void {
    const projectId = this.projects.selectedProject()?.id;
    const sourceId = this.library.activeSourceId();
    if (projectId === undefined || sourceId === null || this.isBusy()) {
      return;
    }
    const isStillShown = () => this.library.isActive(projectId, sourceId);
    this.operations
      .run(
        action,
        successMessage,
        (signal) => request(projectId, sourceId, signal),
        isStillShown,
      )
      .subscribe((result) => {
        if (result !== null && isStillShown()) {
          this.library.replaceChunks(changedChunks(result));
          this.refreshSource(projectId, sourceId);
        }
      });
  }

  /** The source counts its translated and its outdated parts. */
  private refreshSource(projectId: string, sourceId: string): void {
    from(this.api.getSource(projectId, sourceId)).subscribe({
      next: (source) => {
        if (this.library.isActive(projectId, sourceId)) {
          this.library.updateSource(source);
        }
      },
      error: (error: unknown) =>
        console.warn(
          'Unable to refresh source metadata after a transcript mutation.',
          error,
        ),
    });
  }
}
