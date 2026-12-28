import { Directive } from '@angular/core';
import { BrnRadioGroup } from '@spartan-ng/brain/radio-group';
import { classes } from '@spartan-ng/helm/utils';

/** A group of native radio buttons, of which the brain keeps one chosen. */
@Directive({
  selector: 'hlm-radio-group',
  hostDirectives: [
    {
      directive: BrnRadioGroup,
      inputs: ['name', 'value', 'disabled'],
      outputs: ['valueChange'],
    },
  ],
  host: { 'data-slot': 'radio-group' },
})
export class HlmRadioGroup {
  constructor() {
    classes(() => 'grid gap-2');
  }
}
