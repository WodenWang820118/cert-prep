import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmRadioGroupImports } from '@spartan-ng/helm/radio-group';
import { injectTexts } from '../../../core/domain';
import { PRACTICE_TEXTS, type ListedMistakesOfSource } from '../../domain';

/**
 * The mistakes by source and page, of which one is chosen. As one group of
 * radio buttons it is a single stop of the Tab key, however long it is. The
 * list scrolls in itself, so that the chosen question stays beside it.
 */
@Component({
  selector: 'app-mistake-list',
  imports: [HlmFieldImports, HlmRadioGroupImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block overflow-y-auto p-1' },
  template: `
    <hlm-radio-group
      name="mistake"
      class="gap-6"
      [attr.aria-label]="texts().mistakes.title"
      [value]="chosenId()"
      (valueChange)="mistakeChosen.emit($event)"
    >
      @for (source of sources(); track source.key) {
        @let sourceId = 'mistakes-source-' + $index;
        <div class="grid gap-3">
          <h3 class="wrap-anywhere" [id]="sourceId">{{ source.label }}</h3>
          @for (place of source.places; track place.key) {
            @let placeId = sourceId + '-place-' + $index;
            <div class="grid gap-2">
              <p
                class="flex justify-between gap-3 text-sm text-muted-foreground"
                [id]="placeId"
              >
                <span>{{ place.label }}</span>
                <span>{{ texts().mistakes.missed(place.missCount) }}</span>
              </p>
              @for (mistake of place.mistakes; track mistake.questionId) {
                @let radioId = 'mistake-' + mistake.questionId;
                <label hlmFieldLabel [for]="radioId">
                  <hlm-field class="items-start">
                    <hlm-radio
                      [inputId]="radioId"
                      [value]="mistake.questionId"
                      [aria-describedby]="sourceId + ' ' + placeId"
                    >
                      <hlm-radio-indicator />
                    </hlm-radio>
                    <span class="min-w-0 flex-1">
                      <span
                        class="line-clamp-3 wrap-anywhere"
                        [attr.lang]="mistake.words.contentLanguage"
                      >{{ mistake.words.text }}</span>
                      <span class="mt-1 block text-sm text-muted-foreground">
                        {{ mistake.day }}
                      </span>
                    </span>
                  </hlm-field>
                </label>
              }
            </div>
          }
        </div>
      }
    </hlm-radio-group>
  `,
})
export class MistakeListComponent {
  readonly sources = input.required<readonly ListedMistakesOfSource[]>();
  /** The question on screen beside the list. */
  readonly chosenId = input.required<string>();
  readonly mistakeChosen = output<string>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);

  constructor() {
    const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Moves the list alone; `scrollIntoView` could move the page with it.
    afterRenderEffect(() => {
      this.sources();
      const row = document
        .getElementById(`mistake-${this.chosenId()}`)
        ?.closest('label');
      if (!row) return;
      const above = row.offsetTop < list.scrollTop;
      const below =
        row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight;
      if (above || below) {
        list.scrollTop =
          row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
      }
    });
  }
}
