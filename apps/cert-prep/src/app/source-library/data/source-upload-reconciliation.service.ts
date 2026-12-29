import { inject, Injectable } from '@angular/core';
import {
  catchError,
  concat,
  filter,
  from,
  map,
  type Observable,
  of,
  switchMap,
} from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import {
  injectTexts,
  type SourceOperationEvent,
  type SourceOperationRead,
  type SourceRead,
} from '../../core/domain';
import {
  SOURCE_LIBRARY_TEXTS,
  type UploadAttempt,
  type UploadReport,
} from '../domain';
import { SourceOperationEventsService } from './source-operation-events.service';
import { SourceOperationSnapshotService } from './source-operation-snapshot.service';

/** Finds out at the service what has become of an upload, and cancels it there. */
@Injectable({ providedIn: 'root' })
export class SourceUploadReconciliationService {
  private readonly api = inject(CERT_PREP_API);
  private readonly events = inject(SourceOperationEventsService);
  private readonly snapshot = inject(SourceOperationSnapshotService);
  private readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);

  /** For an upload whose answer was lost. */
  check(attempt: UploadAttempt): Observable<UploadReport> {
    return this.follow(attempt, this.readOperation(attempt));
  }

  cancel(attempt: UploadAttempt): Observable<UploadReport> {
    return this.follow(
      attempt,
      from(
        this.api.cancelSourceOperation(
          attempt.run.projectId,
          attempt.operationId,
        ),
      ).pipe(catchError(() => this.readOperation(attempt))),
    );
  }

  private readOperation(
    attempt: UploadAttempt,
  ): Observable<SourceOperationRead> {
    return from(
      this.api.getSourceOperation(attempt.run.projectId, attempt.operationId),
    );
  }

  /** The state of the operation, then its events while nothing is decided. */
  private follow(
    attempt: UploadAttempt,
    request: Observable<SourceOperationRead>,
  ): Observable<UploadReport> {
    return request.pipe(
      switchMap((operation) => {
        this.assertExpected(attempt, operation);
        return this.readSource(attempt, operation).pipe(
          switchMap((source) => {
            const report = this.report(attempt, operation, source);
            if (report !== null && report.kind !== 'canceling') {
              return of(report);
            }
            const events = this.followEvents(attempt);
            return report === null ? events : concat(of(report), events);
          }),
        );
      }),
      catchError(() => of({ kind: 'unknown' } as const)),
    );
  }

  private followEvents(attempt: UploadAttempt): Observable<UploadReport> {
    return this.events
      .ofOperation(attempt.run.projectId, attempt.operationId)
      .pipe(
        map(({ operation, source }: SourceOperationEvent) => {
          this.assertExpected(attempt, operation);
          return this.report(attempt, operation, source);
        }),
        filter((report) => report !== null),
      );
  }

  /** Nothing as long as the service still receives the file. */
  private report(
    attempt: UploadAttempt,
    operation: SourceOperationRead,
    source: SourceRead | null,
  ): UploadReport | null {
    switch (operation.status) {
      case 'canceled':
        return { kind: 'canceled', source };
      case 'failed':
        return {
          kind: 'failed',
          source,
          error:
            operation.error ?? (() => this.texts().messages.operationFailed),
        };
      case 'cancel_requested':
        return { kind: 'canceling', source };
      case 'succeeded':
        return source === null ? null : { kind: 'accepted', source };
      default:
        if (attempt.cancelRequested) {
          return { kind: 'canceling', source };
        }
        return source === null ? null : { kind: 'accepted', source };
    }
  }

  private readSource(
    attempt: UploadAttempt,
    operation: SourceOperationRead,
  ): Observable<SourceRead | null> {
    const sourceId = operation.source_id ?? attempt.sourceId;
    return sourceId === null
      ? of(null)
      : from(this.api.getSource(attempt.run.projectId, sourceId));
  }

  private assertExpected(
    attempt: UploadAttempt,
    operation: SourceOperationRead,
  ): void {
    if (
      !this.snapshot.isExpectedSourceOperation(
        operation,
        attempt.operationId,
        attempt.run.projectId,
      )
    ) {
      throw new Error('Unexpected source operation.');
    }
  }
}
