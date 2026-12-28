import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmItem } from '@spartan-ng/helm/item';

/** Where a question comes from, and the source's own words. Shows what is known. */
@Component({
  selector: 'app-source-quote',
  imports: [HlmItem],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (citation() || excerpt()) {
      <figure hlmItem class="m-0">
        @if (citation(); as place) {
          <figcaption class="text-sm text-muted-foreground">{{ place }}</figcaption>
        }
        @if (excerpt(); as text) {
          <blockquote class="whitespace-pre-line" [attr.lang]="contentLanguage()">{{ text }}</blockquote>
        }
      </figure>
    }
  `,
})
export class SourceQuoteComponent {
  /** The source and its page or time range (`ReviewDisplayService.citedPlace`). */
  readonly citation = input<string | null>(null);
  readonly excerpt = input<string | null>(null);
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
}
