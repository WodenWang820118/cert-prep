import { inject, Injectable, signal } from '@angular/core';
import { defer, from, of } from 'rxjs';
import { DesktopRuntimeStore } from '../../runtime/data';
import { QuestionsStore } from '../../authoring/data';
import { HealthStore } from '../../runtime/data';
import { OperationStore } from '../data';
import {
  PracticeStore,
  UnfinishedPracticeStore,
  WrongAnswersStore,
} from '../../practice/data';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore, SourceUploadQueueStore } from '../../source-library/data';

@Injectable({ providedIn: 'root' })
export class WorkspaceFacade {
  private readonly desktopRuntime = inject(DesktopRuntimeStore);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly health = inject(HealthStore);
  private readonly operations = inject(OperationStore);
  private readonly practice = inject(PracticeStore);
  private readonly projects = inject(ProjectStore);
  private readonly review = inject(WrongAnswersStore);
  private readonly sourceLibrary = inject(SourceLibraryStore);
  private readonly unfinishedPractice = inject(UnfinishedPracticeStore);
  private readonly uploads = inject(SourceUploadQueueStore);
  readonly hasLoadedBackendState = signal(false);

  loadStartupState(): void {
    from(this.desktopRuntime.load()).subscribe(() => {
      if (!this.desktopRuntime.isBackendReady()) {
        this.operations.status.set('Python backend runtime is required.');
        return;
      }

      if (this.hasLoadedBackendState()) {
        return;
      }

      this.operations
        .run('startup', 'Workspace ready', () =>
          defer(() => {
            this.projects.load();
            return of(undefined);
          }),
        )
        .subscribe((loaded) => {
          if (loaded === null) {
            return;
          }
          this.hasLoadedBackendState.set(true);
          this.health.load();
        });
    });
  }

  selectProject(projectId: string): void {
    this.projects.select(projectId);
    this.uploads.reset();
    this.sourceLibrary.reset();
    this.questionsStore.reset();
    this.practice.reset();
    this.review.reset();

    this.sourceLibrary.loadLatestSource(projectId);
    this.questionsStore.load(projectId);
    this.review.load(projectId);
    this.unfinishedPractice.load(projectId);
    this.operations.status.set('Project loaded');
  }
}
