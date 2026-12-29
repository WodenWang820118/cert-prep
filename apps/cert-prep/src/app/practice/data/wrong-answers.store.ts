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
  /** The learner's day when the list was last asked for; nothing before. */
  private askedOn: string | null = null;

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
        // The list is still the one of an earlier day, or none at all.
        this.askedOn = '';
      }
    });
  }

  load(projectId: string): void {
    if (this.projects.selectedProject()?.id !== projectId) {
      return;
    }
    this.askedOn = today();
    if (this.queryEnabled()) {
      this.askAnew();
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

  /** For a page that is looked at again: it may have been open overnight. */
  refreshOnAnotherDay(): void {
    if (this.askedOn !== null && this.askedOn !== today()) {
      this.refresh();
    }
  }

  /** Puts the mistake as it is now in its place in the list. */
  replace(changed: WrongAnswerRead): void {
    this.wrongAnswers.update((wrongAnswers) =>
      wrongAnswers.map((wrongAnswer) =>
        wrongAnswer.question_id === changed.question_id ? changed : wrongAnswer,
      ),
    );
    if (this.resource.isLoading()) {
      this.askAnew();
    }
  }

  reset(): void {
    this.wrongAnswers.set([]);
    this.known.set(false);
    this.failed.set(false);
  }

  /**
   * A list on its way may be from before what has just changed. `reload` alone
   * would wait for it and do nothing, so it is dropped first.
   */
  private askAnew(): void {
    if (this.resource.isLoading()) {
      this.resource.set(this.wrongAnswers());
    }
    this.resource.reload();
  }
}

function today(): string {
  return new Date().toDateString();
}
