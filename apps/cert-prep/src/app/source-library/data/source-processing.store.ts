import { effect, inject, Injectable, untracked } from '@angular/core';
import {
  forkJoin,
  from,
  map,
  type Observable,
  type Subscription,
} from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import {
  injectTexts,
  isSourceOperationEventTerminal,
  messageSignal,
  type ChunkRead,
  type SourceOperationEvent,
  type SourceRead,
} from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  canRetrySourceProcessing,
  isBeingProcessed,
  SOURCE_LIBRARY_TEXTS,
} from '../domain';
import { SourceCancellationService } from './source-cancellation.service';
import { SourceLibraryStore } from './source-library.store';
import { SourceOperationEventsService } from './source-operation-events.service';

interface FollowedSource {
  readonly projectId: string;
  readonly sourceId: string;
  /** Unknown until the first event when the source alone is known. */
  operationId: string | null;
}

/**
 * Follows the service's work on the active source, tells when its progress is
 * not known, and stops the work or starts it again.
 */
@Injectable({ providedIn: 'root' })
export class SourceProcessingStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly cancellation = inject(SourceCancellationService);
  private readonly events = inject(SourceOperationEventsService);
  private readonly library = inject(SourceLibraryStore);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  /** Kept after its events have ended, to follow the same work again. */
  private followed: FollowedSource | null = null;
  private eventSubscription: Subscription | null = null;
  private chunkSubscription: Subscription | null = null;

  /** Why the state on screen may be an old one. */
  readonly streamError = messageSignal();

  constructor() {
    effect(() => {
      this.projects.selectedProjectId();
      this.library.activeSourceId();
      untracked(() => this.leaveInactiveSource());
    });
    effect(() => {
      const source = this.library.readActiveSource();
      if (source !== null) {
        untracked(() => this.followWhileProcessed(source, null));
      }
    });
  }

  /** Follows the work on a source; without an operation, whatever works on it. */
  follow(
    projectId: string,
    sourceId: string,
    operationId: string | null,
  ): void {
    if (this.isFollowing(projectId, sourceId)) {
      return;
    }
    this.stop();
    const followed: FollowedSource = { projectId, sourceId, operationId };
    this.followed = followed;
    this.streamError.set(null);
    let hasEnded = false;
    this.eventSubscription = (
      operationId === null
        ? this.events.ofSource(projectId, sourceId)
        : this.events.ofOperation(projectId, operationId)
    ).subscribe({
      next: (event) => {
        hasEnded ||= isSourceOperationEventTerminal(event);
        this.apply(followed, event);
      },
      error: () => this.endEvents(followed, false),
      complete: () => this.endEvents(followed, hasEnded),
    });
  }

  /** Reads a source and its excerpts after work on it, and makes it active. */
  refreshSource(projectId: string, sourceId: string): void {
    if (!this.library.isActive(projectId, sourceId)) {
      this.library.awaitSource(sourceId);
    }
    forkJoin({
      source: from(this.api.getSource(projectId, sourceId)),
      chunks: this.readChunks(projectId, sourceId),
    }).subscribe({
      next: ({ source, chunks }) => {
        this.library.updateSource(source);
        if (!this.library.isActive(projectId, sourceId)) return;
        this.library.setChunks(chunks);
        this.streamError.set(null);
        this.followWhileProcessed(source, this.knownOperationId(sourceId));
      },
      error: () => this.reportUnknownState(),
    });
  }

  /** Follows the work again after its events broke off. */
  retryFollowing(): void {
    const projectId = this.projects.selectedProject()?.id;
    const sourceId = this.library.activeSourceId();
    if (projectId === undefined || sourceId === null) {
      return;
    }
    this.streamError.set(null);
    const operationId = this.knownOperationId(sourceId);
    if (operationId !== null) {
      this.follow(projectId, sourceId, operationId);
    } else {
      this.refreshSource(projectId, sourceId);
    }
  }

  cancel(): void {
    const source = this.library.activeSource();
    if (source === null || !isBeingProcessed(source)) {
      return;
    }
    this.operations
      .run('source-cancel', 'Parsing cancellation requested', (signal) =>
        this.cancellation.request(source, signal),
      )
      .subscribe((operation) => {
        if (operation !== null) {
          this.follow(source.project_id, source.id, operation.id);
          // On its own: the learner may turn to another source before the end.
          this.cancellation
            .awaitEnd(source, operation.id)
            .subscribe({ error: () => undefined });
        }
      });
  }

  retry(): void {
    const source = this.library.activeSource();
    if (source === null || !canRetrySourceProcessing(source)) {
      return;
    }
    this.operations
      .run('source-retry', 'Parsing restarted', (signal) =>
        this.api.retrySourceProcessing(source.project_id, source.id, {
          signal,
        }),
      )
      .subscribe((operation) => {
        if (operation !== null) {
          this.streamError.set(null);
          this.follow(source.project_id, source.id, operation.id);
        }
      });
  }

  private followWhileProcessed(
    source: SourceRead,
    operationId: string | null,
  ): void {
    if (
      isBeingProcessed(source) &&
      this.library.isActive(source.project_id, source.id)
    ) {
      this.follow(source.project_id, source.id, operationId);
    }
  }

  private apply(followed: FollowedSource, event: SourceOperationEvent): void {
    const { projectId, sourceId } = followed;
    if (!this.library.isActive(projectId, sourceId)) return;
    followed.operationId = event.operation.id;
    if (event.source === null) return;
    this.library.updateSource(event.source);
    this.refreshChunks(projectId, sourceId);
  }

  private endEvents(followed: FollowedSource, isExpected: boolean): void {
    if (this.followed === followed && !isExpected) {
      this.reportUnknownState();
    }
  }

  /** The answer to an earlier event is dropped: it can come after a later one. */
  private refreshChunks(projectId: string, sourceId: string): void {
    this.chunkSubscription?.unsubscribe();
    this.chunkSubscription = this.readChunks(projectId, sourceId).subscribe({
      next: (chunks) => {
        if (!this.library.isActive(projectId, sourceId)) return;
        this.library.setChunks(chunks);
        this.streamError.set(null);
      },
      error: () => {
        if (this.library.isActive(projectId, sourceId)) {
          this.reportUnknownState();
        }
      },
    });
  }

  private readChunks(
    projectId: string,
    sourceId: string,
  ): Observable<ChunkRead[]> {
    return from(this.api.listSourceChunks(projectId, sourceId)).pipe(
      map(({ items }) => items),
    );
  }

  private reportUnknownState(): void {
    this.streamError.set(() => this.texts().status.notUpdated);
  }

  private knownOperationId(sourceId: string): string | null {
    return this.followed?.sourceId === sourceId
      ? this.followed.operationId
      : null;
  }

  private isFollowing(projectId: string, sourceId: string): boolean {
    return (
      this.eventSubscription?.closed === false &&
      this.followed?.projectId === projectId &&
      this.followed.sourceId === sourceId
    );
  }

  private leaveInactiveSource(): void {
    if (
      this.followed !== null &&
      this.library.isActive(this.followed.projectId, this.followed.sourceId)
    ) {
      return;
    }
    this.stop();
    this.streamError.set(null);
  }

  private stop(): void {
    this.eventSubscription?.unsubscribe();
    this.eventSubscription = null;
    this.chunkSubscription?.unsubscribe();
    this.chunkSubscription = null;
    this.followed = null;
  }
}
