import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The head of a page: its name, a line about it, and the page's own actions. */
@Component({
  selector: 'app-page-head',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex flex-wrap items-end justify-between gap-x-5 gap-y-3',
  },
  template: `
    <div class="min-w-0 flex-[1_1_288px]">
      <h1
        [attr.id]="headingId()"
        class="text-2xl text-balance focus:outline-none"
        tabindex="-1"
      >{{ heading() }}</h1>
      @if (description(); as text) {
        <p class="mt-1 max-w-3xl text-muted-foreground">{{ text }}</p>
      }
    </div>
    <div class="flex flex-wrap items-center gap-3 empty:hidden">
      <ng-content />
    </div>
  `,
})
export class PageHeadComponent {
  readonly heading = input.required<string>();
  readonly headingId = input<string | null>(null);
  readonly description = input<string | null>(null);
}
