import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

@Directive({
  selector: 'legend[hlmFieldLegend]',
  host: { 'data-slot': 'field-legend' },
})
export class HlmFieldLegend {
  constructor() {
    classes(() => 'pb-2 font-semibold');
  }
}
