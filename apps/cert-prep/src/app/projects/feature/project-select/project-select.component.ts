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
import { ButtonComponent } from '../../../core/ui';
import { ProjectStore } from '../../data';
import { PROJECTS_TEXTS } from '../../domain';
import { ProjectCreateFormComponent } from '../project-create-form/project-create-form.component';

/**
 * The project the learner works in, and the way to a new one. Without a
 * project it shows nothing: the shell then has the form in the page.
 */
@Component({
  selector: 'app-project-select',
  imports: [ButtonComponent, HlmDialogImports, HlmNativeSelect, ProjectCreateFormComponent],
  templateUrl: './project-select.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'contents' },
})
export class ProjectSelectComponent {
  protected readonly projects = inject(ProjectStore);
  protected readonly texts = injectTexts(PROJECTS_TEXTS);
  protected readonly creating = signal(false);
  private createdProjectId: string | null = null;
  /**
   * The project the learner picked, or created. The shell handles both (the
   * workspace facade resets and reloads the other contexts), so this upstream
   * context does not depend on its downstream contexts.
   */
  readonly projectSelected = output<string>();
  /** Comes when the dialog is gone and has given the focus back. */
  readonly projectCreated = output<string>();

  protected finishCreating(projectId: string): void {
    this.createdProjectId = projectId;
    this.creating.set(false);
  }

  protected closeForm(): void {
    this.creating.set(false);
    const projectId = this.createdProjectId;
    this.createdProjectId = null;
    if (projectId !== null) this.projectCreated.emit(projectId);
  }
}
