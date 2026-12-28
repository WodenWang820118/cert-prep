import {
  ChangeDetectionStrategy,
  Component,
  inject,
  output,
  signal,
} from '@angular/core';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { injectTexts } from '../../../core/domain';
import { ProjectStore } from '../../data';
import { PROJECTS_TEXTS } from '../../domain';
import { ProjectCreateFormComponent } from '../project-create-form/project-create-form.component';

/** The value of the last entry, which opens the form instead of a project. */
const NEW_PROJECT = '';

/**
 * The project the learner works in, and the way to a new one. Without a
 * project it shows nothing: the shell then has the form in the page.
 */
@Component({
  selector: 'app-project-select',
  imports: [HlmDialogImports, HlmNativeSelect, ProjectCreateFormComponent],
  templateUrl: './project-select.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'contents' },
})
export class ProjectSelectComponent {
  protected readonly projects = inject(ProjectStore);
  protected readonly texts = injectTexts(PROJECTS_TEXTS);
  protected readonly newProject = NEW_PROJECT;
  protected readonly creating = signal(false);
  /**
   * The project the learner picked, from the list or by creating it. The shell
   * handles it (the workspace facade resets and reloads the other contexts),
   * so this upstream context does not depend on its downstream contexts.
   */
  readonly projectSelected = output<string>();

  protected choose(select: HTMLSelectElement): void {
    if (select.value !== NEW_PROJECT) {
      this.projectSelected.emit(select.value);
      return;
    }
    // The entry is a command: the select keeps showing the open project.
    select.value = this.projects.selectedProjectId() ?? NEW_PROJECT;
    this.creating.set(true);
  }

  protected finishCreating(projectId: string): void {
    this.projectSelected.emit(projectId);
    this.creating.set(false);
  }
}
