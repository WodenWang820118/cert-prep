import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS, type AnswerSheetColumn } from '../../domain';

/** The practice as an answer sheet: a column for each question, a bubble for each choice. */
@Component({
  selector: 'app-answer-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './answer-sheet.component.css',
  template: `
    <div #strip class="strip" role="group" [attr.aria-label]="texts().label">
      @for (column of columns(); track column.number) {
        <button
          type="button"
          [disabled]="!column.reachable"
          [attr.aria-current]="column.shown ? 'true' : null"
          [attr.aria-label]="texts().question(column.number, column.state, column.blank)"
          (click)="questionOpened.emit(column.number)"
        >
          {{ column.number }}
          @for (mark of column.marks; track $index) {
            <i [class]="'is-' + mark"></i>
          }
        </button>
      }
    </div>
  `,
})
export class AnswerSheetComponent {
  readonly columns = input.required<readonly AnswerSheetColumn[]>();
  /** The number of the question the learner wants to see. */
  readonly questionOpened = output<number>();

  private readonly allTexts = injectTexts(PRACTICE_TEXTS);
  protected readonly texts = computed(() => this.allTexts().sheet);
  private readonly strip =
    viewChild.required<ElementRef<HTMLElement>>('strip');
  private readonly shownIndex = computed(() =>
    this.columns().findIndex((column) => column.shown),
  );

  constructor() {
    // Moves the strip alone; `scrollIntoView` could move the page with it.
    afterRenderEffect(() => {
      const strip = this.strip().nativeElement;
      const column = strip.children[this.shownIndex()];
      if (column instanceof HTMLElement) {
        strip.scrollLeft =
          column.offsetLeft - (strip.clientWidth - column.offsetWidth) / 2;
      }
    });
  }
}
