import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTextarea } from '@spartan-ng/helm/textarea';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { ProjectStore } from '../../data';
import { PROJECTS_TEXTS } from '../../domain';

/** Asks for the name and the description of a new project and creates it. */
@Component({
  selector: 'app-project-create-form',
  imports: [FormsModule, ButtonComponent, HlmAlert, HlmInput, HlmTextarea],
  templateUrl: './project-create-form.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class ProjectCreateFormComponent {
  protected readonly operations = inject(OperationStore);
  protected readonly projects = inject(ProjectStore);
  protected readonly texts = injectTexts(PROJECTS_TEXTS);
  private readonly submitted = signal(false);

  /** In a dialog, where the shell's own message lies behind the page. */
  readonly showsFailure = input(false);
  /** The id of the new project. */
  readonly created = output<string>();

  protected readonly failure = computed(() =>
    this.showsFailure() && this.submitted() ? this.operations.error() : null,
  );

  constructor() {
    // The message was about this form: it does not stay on the page behind it.
    inject(DestroyRef).onDestroy(() => {
      if (this.failure() !== null) this.operations.error.set(null);
    });
  }

  protected createProject(): void {
    this.submitted.set(true);
    this.projects.createFromForm((project) => this.created.emit(project.id));
  }
}
