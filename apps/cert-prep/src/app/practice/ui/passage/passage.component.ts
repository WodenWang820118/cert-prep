import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  viewChild,
} from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { injectTexts } from '../../../core/domain';
import { passageParagraphs, PRACTICE_TEXTS } from '../../domain';

/**
 * The text a question is about, in a box that scrolls in itself, or that it was
 * not read and where to look it up. Questions that follow each other on one text
 * leave it where the learner reads; another text starts at its top. The box is a
 * named stop of the Tab key, so that the arrow keys scroll it. It scrolls by
 * itself instead of with `hlm-scroll-area`, whose scroll bars need one more
 * library and give the keyboard nothing more.
 */
@Component({
  selector: 'app-passage',
  imports: [HlmAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './passage.component.css',
  template: `
    @if (paragraphs(); as paragraphs) {
      <p id="passage-title" class="flex-none text-muted-foreground">
        {{ texts().title }}
      </p>
      <div
        #box
        class="box"
        role="region"
        tabindex="0"
        aria-labelledby="passage-title"
      >
        <div class="text" [attr.lang]="contentLanguage()">
          @for (paragraph of paragraphs; track $index) {
            <p>{{ paragraph }}</p>
          }
        </div>
      </div>
    } @else {
      <div hlmAlert class="flex-col gap-0">
        <p id="passage-not-read">{{ texts().notRead }}</p>
        @if (citation(); as place) {
          <p>{{ place }}</p>
        }
      </div>
    }
  `,
})
export class PassageComponent {
  /** As it is stored; `null` when it was not read. */
  readonly text = input.required<string | null>();
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
  /** The source and the place in it, as far as they are known. */
  readonly citation = input<string | null>(null);

  private readonly allTexts = injectTexts(PRACTICE_TEXTS);
  protected readonly texts = computed(() => this.allTexts().passage);
  protected readonly paragraphs = computed(() => {
    const text = this.text();
    return text === null ? null : passageParagraphs(text);
  });
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');

  constructor() {
    afterRenderEffect(() => {
      this.text();
      const box = this.box()?.nativeElement;
      if (box) box.scrollTop = 0;
    });
  }
}
