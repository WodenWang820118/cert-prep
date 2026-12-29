import { inject, Injectable } from '@angular/core';
import { CERT_PREP_API } from '../../core/data';
import type { SourceOperationRead } from '../../core/domain';
import type { SourceOperationEvent } from '../../core/domain';
import { catchError, defer, from, of, switchMap, takeWhile, tap } from 'rxjs';
import type { DetachedTombstone } from '../domain';
import { SourceOperationEventsService } from './source-operation-events.service';
import { SourceOperationSnapshotService } from './source-operation-snapshot.service';

@Injectable({ providedIn: 'root' })
export class DetachedOperationTombstoneTracker {
  private readonly api = inject(CERT_PREP_API);
  private readonly events = inject(SourceOperationEventsService);
  private readonly snapshot = inject(SourceOperationSnapshotService);
  private readonly tombstones = new Map<string, DetachedTombstone>();

  track(projectId: string, operationId: string): void {
    const key = `${projectId}:${operationId}`;
    if (this.tombstones.has(key)) return;
    const tombstone: DetachedTombstone = {
      key,
      projectId,
      operationId,
      subscription: null,
    };
    this.tombstones.set(key, tombstone);
    this.reconcile(tombstone);
  }

  private reconcile(tombstone: DetachedTombstone): void {
    if (this.tombstones.get(tombstone.key) !== tombstone) return;
    const subscription = defer(() =>
      this.api.cancelSourceOperation(tombstone.projectId, tombstone.operationId),
    )
      .pipe(
        catchError(() =>
          from(
            this.api.getSourceOperation(
              tombstone.projectId,
              tombstone.operationId,
            ),
          ),
        ),
        switchMap((operation) =>
          this.finishWhenDurable(tombstone, operation)
            ? of(operation)
            : this.events.ofOperation(
                tombstone.projectId,
                tombstone.operationId,
              ),
        ),
        tap((value) => {
          const operation = isSourceOperationEvent(value)
            ? value.operation
            : value;
          this.finishWhenDurable(tombstone, operation);
        }),
        takeWhile(() => this.tombstones.has(tombstone.key)),
        catchError(() => {
          this.tombstones.delete(tombstone.key);
          return of(null);
        }),
      )
      .subscribe();
    tombstone.subscription = subscription;
  }

  private finishWhenDurable(
    tombstone: DetachedTombstone,
    operation: SourceOperationRead,
  ): boolean {
    if (
      !this.snapshot.isExpectedSourceOperation(
        operation,
        tombstone.operationId,
        tombstone.projectId,
      ) ||
      !['cancel_requested', 'canceled', 'failed', 'succeeded'].includes(
        operation.status,
      )
    ) {
      return false;
    }
    this.tombstones.delete(tombstone.key);
    tombstone.subscription?.unsubscribe();
    tombstone.subscription = null;
    return true;
  }
}

function isSourceOperationEvent(
  value: SourceOperationRead | SourceOperationEvent,
): value is SourceOperationEvent {
  return 'operation' in value;
}
