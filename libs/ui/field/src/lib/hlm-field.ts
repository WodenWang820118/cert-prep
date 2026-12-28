import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/** A control and its label in one row. */
@Directive({
  selector: 'hlm-field',
  host: { 'data-slot': 'field' },
})
export class HlmField {
  constructor() {
    classes(() => 'flex items-center gap-3');
  }
}
