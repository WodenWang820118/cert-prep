import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The bar at the lower edge of a page: what the page shows about its place at
 * the left, the main action (`barAction`) at the right. It stays while the page
 * scrolls; the shell gives a page with this bar the whole main area.
 */
@Component({
  selector: 'app-action-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'sticky bottom-0 mt-auto flex items-center gap-6 border-t border-border bg-background px-6 py-2 max-[721px]:gap-3 max-[721px]:px-3',
  },
  template: `
    <div class="min-w-0 flex-1"><ng-content /></div>
    <div class="flex-none empty:hidden"><ng-content select="[barAction]" /></div>
  `,
})
export class ActionBarComponent {}
