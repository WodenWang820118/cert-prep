import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/** A piece of content that lies back on the page, such as a quote. */
@Directive({
  selector: '[hlmItem]',
  host: { 'data-slot': 'item' },
})
export class HlmItem {
  constructor() {
    classes(() => 'flex w-full flex-col gap-1 rounded-md bg-muted px-4 py-3');
  }
}
