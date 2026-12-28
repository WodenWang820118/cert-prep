import { Directive } from '@angular/core';
import { BrnTabsList } from '@spartan-ng/brain/tabs';
import { classes } from '@spartan-ng/helm/utils';

@Directive({
  selector: '[hlmTabsList],hlm-tabs-list',
  exportAs: 'hlmTabsList',
  hostDirectives: [BrnTabsList],
  host: { 'data-slot': 'tabs-list' },
})
export class HlmTabsList {
  constructor() {
    classes(() => 'inline-flex w-fit items-center gap-1');
  }
}
