import { Directive } from '@angular/core';
import { BrnSeparator } from '@spartan-ng/brain/separator';
import { classes } from '@spartan-ng/helm/utils';

/** A rule between two parts of a page. */
@Directive({
  selector: 'hlm-separator',
  hostDirectives: [BrnSeparator],
  host: { 'data-slot': 'separator' },
})
export class HlmSeparator {
  constructor() {
    classes(() => 'block h-px w-full bg-border');
  }
}
