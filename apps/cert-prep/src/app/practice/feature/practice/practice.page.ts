import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  Injector,
  OnInit,
  viewChild,
} from '@angular/core';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { RunningPracticeStore } from '../../data';
import { PRACTICE_TEXTS } from '../../domain';
import { PracticeSessionComponent } from '../practice-session/practice-session.component';
import { PracticeStartComponent } from '../practice-start/practice-start.component';

/** The choice of a practice, and in its place the practice while it runs. */
@Component({
  selector: 'app-practice-page',
  imports: [PracticeSessionComponent, PracticeStartComponent],
  templateUrl: './practice.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'contents' },
})
export class PracticePage implements OnInit {
  protected readonly running = inject(RunningPracticeStore);
  private readonly injector = inject(Injector);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly start = viewChild(PracticeStartComponent);

  constructor() {
    effect(() => {
      if (
        this.questionsStore.questionsError() ||
        this.sourceImport.sourcesError()
      ) {
        this.operations.fail(() => this.texts().messages.dataNotLoaded);
      }
    });
  }

  ngOnInit(): void {
    // A practice goes on where it was; one that is over makes room for the next.
    this.running.closeResult();
    const project = this.projects.selectedProject();
    if (project === null) {
      return;
    }
    this.questionsStore.load(project.id);
    if (this.sourceImport.sources().length === 0) {
      this.sourceImport.loadLatestSource(project.id);
    }
  }

  protected practiseAgain(): void {
    this.running.closeResult();
    afterNextRender(() => this.start()?.focusScope(), {
      injector: this.injector,
    });
  }
}
