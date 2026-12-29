import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
} from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { WrongAnswersStore } from '../../practice/data';
import { ProjectSelectComponent } from '../../projects/feature';
import { SourceLibraryStore } from '../../source-library/data';
import { CORE_TEXTS, injectTexts } from '../domain';

/**
 * The project and the four destinations of the app. How many mistakes are due
 * changes with the day, also while the app stays open.
 */
@Component({
  selector: 'app-top-bar',
  imports: [ProjectSelectComponent, RouterLink, RouterLinkActive],
  templateUrl: './top-bar.component.html',
  styleUrl: './top-bar.component.css',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    '(window:focus)': 'mistakes.refreshOnAnotherDay()',
    '(document:visibilitychange)': 'mistakes.refreshOnAnotherDay()',
  },
})
export class TopBarComponent {
  protected readonly texts = injectTexts(CORE_TEXTS);
  private readonly sources = inject(SourceLibraryStore).sources;
  protected readonly mistakes = inject(WrongAnswersStore);

  readonly projectSelected = output<string>();
  readonly projectCreated = output<string>();

  /** A `count` of nothing is not shown; a `name` says what the count is. */
  protected readonly destinations = computed(() => {
    const due = this.mistakes.due().length;
    return [
      { id: 'sources' as const, count: this.sources().length, name: null },
      { id: 'practice' as const, count: 0, name: null },
      {
        id: 'mistakes' as const,
        count: due,
        name: due === 0 ? null : this.texts().mistakesDue(due),
      },
      { id: 'settings' as const, count: 0, name: null },
    ];
  });
}
