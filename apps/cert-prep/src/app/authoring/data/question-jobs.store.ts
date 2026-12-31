import { computed, inject, Injectable, signal } from '@angular/core';
import { forkJoin, from, map, Observable, Subscription, tap } from 'rxjs';
import { CERT_PREP_API, CertPrepSseClient, OperationStore } from '../../core/data';
import {
  injectTexts,
  isQuestionJobsEventTerminal,
  messageSignal,
  thrownErrorMessage,
  type QuestionGenerationJobRead,
  type QuestionJobsEvent,
  type SourceRead,
} from '../../core/domain';
import {
  AUTHORING_TEXTS,
  canHaveQuestionJobs,
  hasActiveQuestionJobs,
  summarizeQuestionJobs,
} from '../domain';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore } from '../../source-library/data';

@Injectable({ providedIn: 'root' })
export class QuestionJobsStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly texts = injectTexts(AUTHORING_TEXTS);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly sourceLibrary = inject(SourceLibraryStore);
  private readonly sse = inject(CertPrepSseClient);
  private questionJobsSourceKey: string | null = null;
  private streamSourceKey: string | null = null;
  private streamSubscription: Subscription | null = null;
  private settledKey: string | null = null;
  private streamTerminalSeen = false;
  /** The sources that were shown while they were in work and whose jobs are not read since. */
  private readonly inWorkSourceIds = new Set<string>();

  readonly questionJobs = signal<QuestionGenerationJobRead[]>([]);
  readonly streamError = messageSignal();
  /** The source whose jobs are asked to stop; another one can be chosen before the answer. */
  private readonly cancelingSourceKey = signal<string | null>(null);
  readonly cancelingQuestionJobs = computed(
    () =>
      this.cancelingSourceKey() !== null &&
      this.cancelingSourceKey() ===
        `${this.projects.selectedProjectId()}:${this.sourceLibrary.activeSource()?.id}`,
  );
  /** From the click on until the language model has finished its answer. */
  readonly isCanceling = computed(
    () =>
      this.cancelingQuestionJobs() ||
      this.questionJobs().some((job) => job.status === 'cancel_requested'),
  );
  readonly questionJobSummary = computed(() =>
    summarizeQuestionJobs(this.questionJobs()),
  );
  readonly canCancelActiveQuestionJobs = computed(() =>
    this.questionJobs().some(
      (job) =>
        job.cancellable && ['pending', 'running'].includes(job.status),
    ),
  );

  reset(): void {
    this.questionJobs.set([]);
    this.questionJobsSourceKey = null;
    this.stopJobStream();
    this.resetStreamError();
  }

  syncJobStream(
    projectId: string | null,
    source: SourceRead | null,
    loadQuestions: (projectId: string) => void,
  ): void {
    const sourceKey =
      projectId !== null && source !== null
        ? `${projectId}:${source.id}`
        : null;
    const hasActiveJobs =
      sourceKey !== null &&
      this.streamSourceKey === sourceKey &&
      hasActiveQuestionJobs(this.questionJobs());
    if (source?.status === 'processing') this.inWorkSourceIds.add(source.id);
    const shouldStream =
      sourceKey !== null && (canHaveQuestionJobs(source) || hasActiveJobs);

    if (shouldStream && source !== null && projectId !== null) {
      this.ensureJobStream(projectId, source.id, loadQuestions);
    } else if (sourceKey === null) {
      this.stopJobStream({ clearJobs: true });
    } else if (
      this.questionJobsSourceKey !== null &&
      this.questionJobsSourceKey !== sourceKey
    ) {
      this.stopJobStream({ clearJobs: true });
    } else if (!hasActiveJobs) {
      this.stopJobStream();
    }
  }

  setQuestionJobs(jobs: QuestionGenerationJobRead[]): void {
    this.questionJobs.set(jobs);
  }

  ensureJobStream(
    projectId: string,
    sourceId: string,
    loadQuestions: (projectId: string) => void,
  ): void {
    const nextKey = `${projectId}:${sourceId}`;
    if (
      this.streamSourceKey === nextKey &&
      (this.streamSubscription !== null ||
        (this.settledKey === nextKey &&
          !hasActiveQuestionJobs(this.questionJobs())))
    ) {
      return;
    }
    this.stopJobStream({ clearJobs: this.questionJobsSourceKey !== nextKey });
    this.streamSourceKey = nextKey;
    this.settledKey = null;
    this.streamTerminalSeen = false;
    this.resetStreamError();
    if (this.inWorkSourceIds.has(sourceId)) loadQuestions(projectId);
    this.loadQuestionJobs(projectId, sourceId).subscribe({
      next: () => {
        if (this.streamSourceKey !== nextKey || this.streamSubscription !== null) {
          return;
        }
        const jobs = this.questionJobs();
        // The jobs of an import begin a moment after its source is ready.
        const areJobsExpected =
          this.inWorkSourceIds.delete(sourceId) && jobs.length === 0;
        if (areJobsExpected || hasActiveQuestionJobs(jobs)) {
          this.startJobStream(projectId, sourceId, loadQuestions);
        } else {
          this.settledKey = nextKey;
        }
      },
      error: () => this.handleStreamError(nextKey),
    });
  }

  stopJobStream(options: { clearJobs?: boolean } = {}): void {
    this.streamSubscription?.unsubscribe();
    this.streamSubscription = null;
    this.streamSourceKey = null;
    this.settledKey = null;
    this.streamTerminalSeen = false;
    if (options.clearJobs) {
      // The effect that starts the stream reads the jobs: another empty list would start it again.
      this.questionJobs.update((jobs) => (jobs.length === 0 ? jobs : []));
      this.questionJobsSourceKey = null;
      this.resetStreamError();
    }
  }

  loadQuestionJobs(projectId: string, sourceId: string): Observable<void> {
    const sourceKey = `${projectId}:${sourceId}`;
    return from(this.api.listSourceQuestionJobs(projectId, sourceId)).pipe(
      tap((jobs) => {
        if (!this.isCurrentProjectSource(projectId, sourceId)) return;
        this.questionJobsSourceKey = sourceKey;
        this.questionJobs.set(jobs.items);
      }),
      map(() => undefined),
    );
  }

  retryJobStream(
    projectId: string,
    sourceId: string,
    loadQuestions: (projectId: string) => void,
  ): void {
    this.stopJobStream();
    const key = `${projectId}:${sourceId}`;
    this.streamSourceKey = key;
    this.settledKey = null;
    this.resetStreamError();
    loadQuestions(projectId);
    this.startJobStream(projectId, sourceId, loadQuestions);
  }

  cancelActiveQuestionJobs(): void {
    const projectId = this.projects.selectedProjectId();
    const sourceId = this.sourceLibrary.activeSource()?.id ?? null;
    if (projectId === null || sourceId === null || this.cancelingQuestionJobs()) {
      return;
    }
    const jobs = this.questionJobs().filter(
      (job) =>
        job.cancellable && ['pending', 'running'].includes(job.status),
    );
    if (jobs.length === 0) return;

    const sourceKey = `${projectId}:${sourceId}`;
    const hasAnswer = (): void =>
      this.cancelingSourceKey.update((key) => (key === sourceKey ? null : key));
    this.cancelingSourceKey.set(sourceKey);
    forkJoin(
      jobs.map((job) =>
        from(this.api.cancelSourceQuestionJob(projectId, sourceId, job.id)),
      ),
    ).subscribe({
      next: (canceled) => {
        hasAnswer();
        if (!this.isCurrentProjectSource(projectId, sourceId)) return;
        const replacements = new Map(canceled.map((job) => [job.id, job]));
        this.questionJobs.update((current) =>
          current.map((job) => replacements.get(job.id) ?? job),
        );
        if (hasActiveQuestionJobs(this.questionJobs())) {
          this.retryJobStream(projectId, sourceId, () => undefined);
        }
      },
      error: (error: unknown) => {
        this.operations.fail(
          thrownErrorMessage(error, () => this.texts().messages.cancelFailed),
        );
        hasAnswer();
      },
    });
  }

  private startJobStream(
    projectId: string,
    sourceId: string,
    loadQuestions: (projectId: string) => void,
  ): void {
    const key = `${projectId}:${sourceId}`;
    if (this.streamSourceKey !== key || this.streamSubscription !== null) return;
    this.streamSubscription = this.sse
      .streamJson<QuestionJobsEvent>(
        `/projects/${encodeURIComponent(projectId)}/sources/${encodeURIComponent(sourceId)}/question-jobs/events`,
        'question-jobs',
        { isTerminal: isQuestionJobsEventTerminal },
      )
      .subscribe({
        next: (event) => {
          if (!this.isCurrentProjectSource(projectId, sourceId)) return;
          this.questionJobsSourceKey = key;
          this.questionJobs.set(event.items);
          this.streamTerminalSeen ||= isQuestionJobsEventTerminal(event);
          loadQuestions(projectId);
        },
        error: () => this.handleStreamError(key),
        complete: () => {
          if (this.streamSourceKey === key) {
            this.streamSubscription = null;
            if (this.streamTerminalSeen) {
              this.settledKey = key;
            } else {
              this.handleStreamError(key);
            }
          }
        },
      });
  }

  private handleStreamError(key: string): void {
    if (this.streamSourceKey !== key) return;
    this.streamSubscription = null;
    if (
      this.questionJobsSourceKey === key &&
      this.sourceLibrary.activeSource()?.status !== 'processing' &&
      !hasActiveQuestionJobs(this.questionJobs())
    ) {
      // A ready source known to have no work: nothing that the learner waits for is lost.
      this.settledKey = key;
      return;
    }
    this.streamError.set(() => this.texts().messages.jobProgressLost);
  }

  private resetStreamError(): void {
    this.streamError.set(null);
  }

  private isCurrentProjectSource(projectId: string, sourceId: string): boolean {
    return (
      this.projects.selectedProjectId() === projectId &&
      this.sourceLibrary.activeSource()?.id === sourceId
    );
  }
}
