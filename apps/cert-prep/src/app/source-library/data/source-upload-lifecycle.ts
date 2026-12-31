import { inject, Injectable } from '@angular/core';
import { injectTexts, type Message, type SourceRead } from '../../core/domain';
import {
  existingSourceOf,
  SOURCE_LIBRARY_TEXTS,
  type MutableUploadRun,
  type SourceUploadItem,
  type SourceUploadLifecycleHooks,
  type TerminalUploadStatus,
  type UploadAttempt,
  type UploadReport,
  type UploadResumeResult,
  type UploadTransportRun,
} from '../domain';
import { catchError, concatMap, defer, EMPTY, from, type Observable, of, ReplaySubject, Subject } from 'rxjs';
import { CERT_PREP_API, RequestErrorWording } from '../../core/data';
import { DetachedOperationTombstoneTracker } from './detached-operation-tombstone-tracker';
import { SourceUploadReconciliationService } from './source-upload-reconciliation.service';

/** Sends the files, so many at a time, until each is accepted, stopped or refused. */
@Injectable({ providedIn: 'root' })
export class SourceUploadLifecycle {
  private readonly api = inject(CERT_PREP_API);
  private readonly detachedTombstones = inject(DetachedOperationTombstoneTracker);
  private readonly reconciliation = inject(SourceUploadReconciliationService);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  private readonly attempts = new Map<string, UploadAttempt>();
  private activeRun: MutableUploadRun | null = null;
  private hooks!: SourceUploadLifecycleHooks;

  configure(hooks: SourceUploadLifecycleHooks): void {
    this.hooks = hooks;
  }

  hasActiveRun(): boolean { return this.activeRun !== null; }

  /** Whether it is still open what has become of the upload of the file. */
  isTracking(itemId: string): boolean { return this.attempts.has(itemId); }

  resume(itemId: string): UploadResumeResult | null {
    const attempt = this.attempts.get(itemId);
    if (attempt === undefined || attempt.slotHeld || !this.owns(attempt) || this.hooks.item(itemId)?.status !== 'status_unavailable' || attempt.run.queuedReconciliationItemIds.includes(itemId)) return null;
    const currentRun = this.activeRun;
    let result: UploadResumeResult;
    if (currentRun !== null) {
      if (!currentRun.itemIds.includes(itemId)) currentRun.itemIds.push(itemId);
      attempt.run = currentRun;
      result = { kind: 'current-run' };
    } else {
      const run = this.createRun(attempt.run.projectId, attempt.run.contextEpoch, attempt.run.concurrency);
      run.itemIds.push(itemId);
      this.activeRun = run;
      attempt.run = run;
      result = { kind: 'new-run', run };
    }
    attempt.run.queuedReconciliationItemIds.push(itemId);
    this.pump(attempt.run);
    return result;
  }

  begin(projectId: string, contextEpoch: number, itemIds: readonly string[], concurrency: number): UploadTransportRun {
    if (this.activeRun !== null) {
      for (const itemId of itemIds) {
        if (!this.activeRun.itemIds.includes(itemId)) this.activeRun.itemIds.push(itemId);
        if (!this.activeRun.queuedItemIds.includes(itemId) && !this.attempts.has(itemId)) this.activeRun.queuedItemIds.push(itemId);
      }
      this.pump(this.activeRun);
      return this.activeRun;
    }
    const run = this.createRun(projectId, contextEpoch, concurrency, itemIds);
    this.activeRun = run;
    this.pump(run);
    return run;
  }

  cancel(itemId: string): void {
    const item = this.hooks.item(itemId);
    if (item?.status === 'queued') {
      if (this.hooks.patch(itemId, { status: 'canceled', error: null })) this.removeQueuedItem(itemId);
      return;
    }
    const attempt = this.attempts.get(itemId);
    if (attempt === undefined || attempt.cancelRequested || !this.owns(attempt)) return;
    attempt.cancelRequested = true;
    this.hooks.patch(itemId, { status: 'cancel_requested', error: null });
    const reports = this.reconciliation.cancel(attempt);
    attempt.controller.abort(new DOMException('The upload was canceled.', 'AbortError'));
    attempt.cancellationSubscription = reports.subscribe((report) => this.take(attempt, report));
  }

  invalidate(): void {
    const attempts = [...this.attempts.values()];
    this.attempts.clear();
    if (this.activeRun !== null) {
      this.activeRun.queuedItemIds = [];
      this.activeRun.queuedReconciliationItemIds = [];
      this.activeRun.sources.splice(0);
      this.completeRun(this.activeRun);
      this.activeRun = null;
    }
    for (const attempt of attempts) {
      attempt.actions.complete();
      attempt.actionSubscription.unsubscribe();
      attempt.cancellationSubscription?.unsubscribe();
      attempt.cancellationSubscription = null;
      this.detachedTombstones.track(attempt.run.projectId, attempt.operationId);
      attempt.controller.abort(new DOMException('The upload context changed.', 'AbortError'));
    }
  }

  private createRun(projectId: string, contextEpoch: number, concurrency: number, itemIds: readonly string[] = []): MutableUploadRun {
    const doneSubject = new ReplaySubject<void>(1);
    return { projectId, contextEpoch, concurrency, itemIds: [...itemIds], queuedItemIds: [...itemIds], queuedReconciliationItemIds: [], activeCount: 0, doneSubject, done: doneSubject.asObservable(), sources: [] };
  }

  private pump(run: MutableUploadRun): void {
    if (!this.hooks.current(run.projectId, run.contextEpoch)) {
      run.queuedItemIds = [];
      run.queuedReconciliationItemIds = [];
      this.completeRun(run);
      if (this.activeRun === run) this.activeRun = null;
      return;
    }
    while (run.activeCount < run.concurrency) {
      const reconciliationItemId = run.queuedReconciliationItemIds.shift();
      if (reconciliationItemId !== undefined) {
        const attempt = this.attempts.get(reconciliationItemId);
        if (attempt === undefined || attempt.run !== run || attempt.slotHeld || !this.owns(attempt) || this.hooks.item(reconciliationItemId)?.status !== 'status_unavailable') continue;
        this.startReconciliation(attempt);
        continue;
      }
      const itemId = run.queuedItemIds.shift();
      if (itemId === undefined) break;
      const item = this.hooks.item(itemId);
      if (item === undefined || item.status !== 'queued' || item.source !== null) continue;
      const actions = new Subject<() => Observable<UploadReport>>();
      const actionSubscription = actions.pipe(concatMap((action) => defer(action).pipe(catchError(() => EMPTY)))).subscribe((report) => this.take(attempt, report));
      const attempt: UploadAttempt = { itemId: item.id, operationId: newOperationId(), controller: new AbortController(), actions, actionSubscription, cancellationSubscription: null, run, sourceId: null, source: null, cancelRequested: false, slotHeld: true };
      if (!this.hooks.patch(item.id, { status: 'uploading', error: null })) { actionSubscription.unsubscribe(); actions.complete(); continue; }
      run.activeCount += 1;
      this.attempts.set(item.id, attempt);
      this.execute(attempt, item);
    }
    this.finishRun(run);
  }

  private startReconciliation(attempt: UploadAttempt): void {
    if (!this.hooks.patch(attempt.itemId, { status: attempt.cancelRequested ? 'cancel_requested' : 'uploading', error: null })) return;
    attempt.slotHeld = true;
    attempt.run.activeCount += 1;
    this.enqueue(attempt, () =>
      attempt.cancelRequested
        ? this.reconciliation.cancel(attempt)
        : this.reconciliation.check(attempt),
    );
  }

  private execute(attempt: UploadAttempt, item: SourceUploadItem): void {
    from(
      this.api.uploadSource(attempt.run.projectId, this.hooks.form(item), {
        headers: { 'X-Cert-Prep-Operation-Id': attempt.operationId },
        signal: attempt.controller.signal,
      }),
    ).subscribe({
      next: (source) =>
        this.enqueue(attempt, () =>
          of({ kind: attempt.cancelRequested ? 'canceling' : 'accepted', source }),
        ),
      error: (error: unknown) =>
        this.enqueue(attempt, () => this.reportOfError(attempt, error)),
    });
  }

  /** A refusal is an answer; anything else leaves open what the service has. */
  private reportOfError(attempt: UploadAttempt, error: unknown): Observable<UploadReport> {
    const existing = existingSourceOf(error);
    if (existing !== null) return of({ kind: 'already-added', existing });
    return !attempt.cancelRequested && !isAbortError(error) && isAuthoritativeClientFailure(error)
      ? of({
          kind: 'failed',
          source: attempt.source,
          error: this.requestErrors.message(error, () => this.texts().messages.uploadIncomplete),
        })
      : this.reconciliation.check(attempt);
  }

  private take(attempt: UploadAttempt, report: UploadReport): void {
    if (!this.owns(attempt)) return;
    if (report.kind === 'unknown') {
      this.pauseForTransportError(attempt);
      return;
    }
    if (report.kind === 'already-added') {
      this.hooks.patch(attempt.itemId, { existing: report.existing });
      this.settle(attempt, 'already_added', null, null);
      return;
    }
    const { source } = report;
    if (source !== null) this.observeSource(attempt, source);
    switch (report.kind) {
      case 'accepted':
        this.handoffSource(attempt, report.source);
        return;
      case 'canceling':
        attempt.cancelRequested = true;
        this.hooks.patch(attempt.itemId, { status: 'cancel_requested', source, error: null });
        return;
      case 'canceled':
        this.settle(attempt, 'canceled', source, null);
        return;
      case 'failed':
        this.settle(attempt, 'failed', source, report.error);
        return;
    }
  }

  private handoffSource(attempt: UploadAttempt, source: SourceRead): void {
    if (source.status === 'canceled') { this.settle(attempt, 'canceled', source, null); return; }
    const existingIndex = attempt.run.sources.findIndex((item) => item.id === source.id);
    if (existingIndex === -1) attempt.run.sources.push(source); else attempt.run.sources[existingIndex] = source;
    this.settle(attempt, 'uploaded', source, null);
  }

  private observeSource(attempt: UploadAttempt, source: SourceRead): void {
    attempt.sourceId = source.id;
    attempt.source = source;
    this.hooks.accept(source, attempt.operationId);
  }

  private settle(attempt: UploadAttempt, status: TerminalUploadStatus, source: SourceRead | null, error: Message | null): void {
    if (!this.owns(attempt)) return;
    this.hooks.patch(attempt.itemId, { status, source, error });
    this.attempts.delete(attempt.itemId);
    attempt.actions.complete();
    attempt.actionSubscription.unsubscribe();
    attempt.cancellationSubscription?.unsubscribe();
    attempt.cancellationSubscription = null;
    this.releaseSlot(attempt);
  }

  private pauseForTransportError(attempt: UploadAttempt): void {
    if (!this.owns(attempt)) return;
    this.hooks.patch(attempt.itemId, { status: 'status_unavailable', source: attempt.source, error: attempt.cancelRequested ? () => this.texts().messages.cancelStatusUnavailable : () => this.texts().messages.uploadStatusUnavailable });
    this.releaseSlot(attempt);
  }

  private enqueue(attempt: UploadAttempt, action: () => Observable<UploadReport>): void {
    if (this.owns(attempt)) attempt.actions.next(action);
  }

  private releaseSlot(attempt: UploadAttempt): void {
    if (!attempt.slotHeld) return;
    attempt.slotHeld = false;
    attempt.run.activeCount = Math.max(0, attempt.run.activeCount - 1);
    queueMicrotask(() => this.pump(attempt.run));
  }

  private removeQueuedItem(itemId: string): void {
    if (this.activeRun === null) return;
    this.activeRun.queuedItemIds = this.activeRun.queuedItemIds.filter((queuedId) => queuedId !== itemId);
    this.pump(this.activeRun);
  }

  private finishRun(run: MutableUploadRun): void {
    if (run.queuedItemIds.length === 0 && run.queuedReconciliationItemIds.length === 0 && run.activeCount === 0) {
      this.completeRun(run);
      if (this.activeRun === run) this.activeRun = null;
    }
  }

  private completeRun(run: MutableUploadRun): void {
    if (!run.doneSubject.closed) { run.doneSubject.next(); run.doneSubject.complete(); }
  }

  private owns(attempt: UploadAttempt): boolean {
    return this.attempts.get(attempt.itemId) === attempt && this.hooks.current(attempt.run.projectId, attempt.run.contextEpoch);
  }
}

function newOperationId(): string {
  const cryptoRef = globalThis.crypto;
  return typeof cryptoRef?.randomUUID === 'function'
    ? cryptoRef.randomUUID()
    : `source-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function isAuthoritativeClientFailure(error: unknown): boolean {
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 425 && status !== 429;
}
