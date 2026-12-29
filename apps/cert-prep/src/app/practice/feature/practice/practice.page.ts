import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  OnInit,
  viewChild,
} from '@angular/core';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { RunningPracticeStore, WrongAnswersStore } from '../../data';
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
  private readonly mistakes = inject(WrongAnswersStore);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly start = viewChild(PracticeStartComponent);

  constructor() {
    this.returnToTheChoices();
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
    this.mistakes.refreshOnAnotherDay();
    if (this.sourceImport.sources().length === 0) {
      this.sourceImport.loadLatestSource(project.id);
    }
  }

  /** Over or given up: the button that had the focus is gone with the practice. */
  private returnToTheChoices(): void {
    let wasRunning = false;
    afterRenderEffect(() => {
      const isRunning = this.running.session() !== null;
      if (
        wasRunning &&
        !isRunning &&
        document.activeElement === document.body
      ) {
        this.start()?.focusScope();
      }
      wasRunning = isRunning;
    });
  }
}
