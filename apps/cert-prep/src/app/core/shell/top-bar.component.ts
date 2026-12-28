import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
} from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { WrongAnswerRetryStore } from '../../practice/data';
import { ProjectSelectComponent } from '../../projects/feature';
import { SourceImportStore } from '../../source-library/data';
import { CORE_TEXTS, injectTexts } from '../domain';

/** The project and the four destinations of the app. */
@Component({
  selector: 'app-top-bar',
  imports: [ProjectSelectComponent, RouterLink, RouterLinkActive],
  templateUrl: './top-bar.component.html',
  styleUrl: './top-bar.component.css',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TopBarComponent {
  protected readonly texts = injectTexts(CORE_TEXTS);
  private readonly sources = inject(SourceImportStore).sources;
  private readonly mistakes = inject(WrongAnswerRetryStore).wrongAnswers;

  readonly projectSelected = output<string>();
  readonly projectCreated = output<string>();

  /** A `count` of nothing is not shown. */
  protected readonly destinations = computed(() => [
    { id: 'sources' as const, count: this.sources().length },
    { id: 'practice' as const, count: 0 },
    { id: 'mistakes' as const, count: this.mistakes().length },
    { id: 'settings' as const, count: 0 },
  ]);
}
