import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { from } from 'rxjs';
import {
  CERT_PREP_API,
  CertPrepHttpResourceClient,
  OperationStore,
} from '../../core/data';
import type { PracticeSessionSummaryRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import { practiceQuestionIds } from '../domain';

/** The practice a project has left open: where it stopped, and its end. */
@Injectable({ providedIn: 'root' })
export class UnfinishedPracticeStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly resources = inject(CertPrepHttpResourceClient);
  private readonly queryEnabled = signal(false);
  private readonly sessionsResource = this.resources.activePracticeSessions(
    () => (this.queryEnabled() ? this.projects.selectedProjectId() : null),
  );

  readonly summary = signal<PracticeSessionSummaryRead | null>(null);
  readonly abandonConfirmationPending = signal(false);
  private readonly summarySync = effect(() => {
    const status = this.sessionsResource.status();
    if (status === 'resolved' || status === 'local') {
      this.summary.set(this.sessionsResource.value()[0] ?? null);
    }
  });

  /** The summary has no numbers, so the session itself is read for them. */
  private readonly sessionResource = rxResource({
    params: () => this.summary() ?? undefined,
    stream: ({ params, abortSignal }) =>
      from(
        this.api.getPracticeSession(params.project_id, params.id, {
          signal: abortSignal,
        }),
      ),
  });
  /** Nothing while the session loads, and when it cannot be read. */
  readonly position = computed(() => {
    if (!this.sessionResource.hasValue()) {
      return null;
    }
    const session = this.sessionResource.value();
    const questionIds = practiceQuestionIds(session);
    const answered = new Set(
      session.attempts.map((attempt) => attempt.question_id),
    );
    const index = questionIds.findIndex((id) => !answered.has(id));
    return index === -1
      ? null
      : { number: index + 1, total: questionIds.length };
  });

  load(projectId: string): void {
    if (this.projects.selectedProject()?.id !== projectId) {
      return;
    }
    if (!this.queryEnabled()) {
      this.queryEnabled.set(true);
      return;
    }
    this.sessionsResource.reload();
    this.abandonConfirmationPending.set(false);
  }

  /** Forgets the project's practice until the next `load`. */
  reset(): void {
    this.summary.set(null);
    this.abandonConfirmationPending.set(false);
  }

  /** The practice goes on, or a new one has started: nothing is left open. */
  clear(): void {
    this.sessionsResource.set([]);
    this.reset();
  }

  requestAbandon(): void {
    if (this.summary() !== null) {
      this.abandonConfirmationPending.set(true);
    }
  }

  cancelAbandon(): void {
    this.abandonConfirmationPending.set(false);
  }

  confirmAbandon(): void {
    const summary = this.summary();
    if (summary === null || !this.abandonConfirmationPending()) {
      return;
    }
    this.operations
      .run('session', 'Practice session abandoned', (signal) =>
        from(
          this.api.abandonPracticeSession(summary.project_id, summary.id, {
            signal,
          }),
        ),
        () => this.projects.selectedProjectId() === summary.project_id,
      )
      .subscribe((abandoned) => {
        if (
          abandoned !== null &&
          this.projects.selectedProjectId() === summary.project_id
        ) {
          this.clear();
        }
      });
  }
}
