import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { CertPrepHttpResourceClient } from '../../core/data';
import type { WrongAnswerRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';

/** The mistakes of the project, and which of them are due for review. */
@Injectable({ providedIn: 'root' })
export class WrongAnswersStore {
  private readonly projects = inject(ProjectStore);
  private readonly resources = inject(CertPrepHttpResourceClient);
  private readonly queryEnabled = signal(false);
  private readonly resource = this.resources.wrongAnswers(() =>
    this.queryEnabled() ? this.projects.selectedProjectId() : null,
  );
  private readonly known = signal(false);

  readonly wrongAnswers = signal<WrongAnswerRead[]>([]);
  /** Whether the list is the project's; an empty one says nothing before. */
  readonly loaded = this.known.asReadonly();
  private readonly failed = signal(false);
  /** Until the list could be loaded, also while it is asked for again. */
  readonly loadFailed = this.failed.asReadonly();
  readonly loading = this.resource.isLoading;

  readonly due = computed(() =>
    this.wrongAnswers().filter((wrongAnswer) => wrongAnswer.is_due),
  );
  /** The nearest review day of the mistakes that are not due, or nothing. */
  readonly nextReviewOn = computed(
    () =>
      this.wrongAnswers()
        .filter((wrongAnswer) => !wrongAnswer.is_due)
        .map((wrongAnswer) => wrongAnswer.next_review_on)
        .sort()[0] ?? null,
  );

  constructor() {
    effect(() => {
      const status = this.resource.status();
      if (status === 'resolved') {
        this.wrongAnswers.set(this.resource.value());
        this.known.set(true);
        this.failed.set(false);
      } else if (status === 'error') {
        this.failed.set(true);
      }
    });
  }

  load(projectId: string): void {
    if (this.projects.selectedProject()?.id !== projectId) {
      return;
    }
    if (this.queryEnabled()) {
      this.resource.reload();
    } else {
      this.queryEnabled.set(true);
    }
  }

  /** Which mistakes are due changes with the day, also while the app is open. */
  refresh(): void {
    const projectId = this.projects.selectedProjectId();
    if (projectId !== null) {
      this.load(projectId);
    }
  }

  reset(): void {
    this.wrongAnswers.set([]);
    this.known.set(false);
    this.failed.set(false);
  }
}
