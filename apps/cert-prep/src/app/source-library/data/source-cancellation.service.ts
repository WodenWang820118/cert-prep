import { inject, Injectable } from '@angular/core';
import {
  catchError,
  EMPTY,
  from,
  ignoreElements,
  type Observable,
  switchMap,
  takeWhile,
  tap,
  throwError,
} from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import {
  isSourceOperationEventTerminal,
  type SourceOperationRead,
  type SourceRead,
} from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import { isBeingProcessed } from '../domain';
import { SourceLibraryStore } from './source-library.store';
import { SourceOperationEventsService } from './source-operation-events.service';

/**
 * Stops the service's work on a source and brings the listed source to the
 * state it ends in, whether the source is the active one or not.
 */
@Injectable({ providedIn: 'root' })
export class SourceCancellationService {
  private readonly api = inject(CERT_PREP_API);
  private readonly events = inject(SourceOperationEventsService);
  private readonly library = inject(SourceLibraryStore);
  private readonly projects = inject(ProjectStore);

  request(
    source: SourceRead,
    signal?: AbortSignal,
  ): Observable<SourceOperationRead> {
    return from(
      this.api.cancelSourceProcessing(source.project_id, source.id, { signal }),
    );
  }

  /** Completes when the work has ended, and fails when that is not known. */
  cancel(source: SourceRead): Observable<never> {
    return this.request(source).pipe(
      switchMap(({ id }) => this.eventsUntilEnd(source, id)),
      catchError((error: unknown) => this.confirmEnd(source, error)),
    );
  }

  /** The same for a cancellation that the service has taken. */
  awaitEnd(source: SourceRead, operationId: string): Observable<never> {
    return this.eventsUntilEnd(source, operationId).pipe(
      catchError((error: unknown) => this.confirmEnd(source, error)),
    );
  }

  private eventsUntilEnd(
    source: SourceRead,
    operationId: string,
  ): Observable<never> {
    return this.events.ofOperation(source.project_id, operationId).pipe(
      takeWhile(
        (event) =>
          this.isInSelectedProject(source) &&
          !isSourceOperationEventTerminal(event),
        true,
      ),
      tap((event) => {
        if (event.source !== null) this.updateListed(event.source);
      }),
      ignoreElements(),
      // What broke the stream is worded for developers, not for the learner.
      catchError(() => throwError(() => ({}))),
    );
  }

  /** The work can have ended before it was to stop, or while the events were lost. */
  private confirmEnd(source: SourceRead, error: unknown): Observable<never> {
    return from(this.api.getSource(source.project_id, source.id)).pipe(
      catchError(() => throwError(() => error)),
      switchMap((current) => {
        this.updateListed(current);
        return isBeingProcessed(current) ? throwError(() => error) : EMPTY;
      }),
    );
  }

  private updateListed(source: SourceRead): void {
    if (this.isInSelectedProject(source)) this.library.updateSource(source);
  }

  private isInSelectedProject({ project_id }: SourceRead): boolean {
    return this.projects.selectedProjectId() === project_id;
  }
}
