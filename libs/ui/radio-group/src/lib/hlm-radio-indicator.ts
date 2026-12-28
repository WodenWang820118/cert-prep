import { ChangeDetectionStrategy, Component } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/** The drawn circle of a radio button; the native one lies unseen over it. */
@Component({
  selector: 'hlm-radio-indicator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-slot': 'radio-group-indicator' },
  template: `<span class="size-2.5 rounded-full group-data-checked/radio:bg-primary"></span>`,
})
export class HlmRadioIndicator {
  constructor() {
    classes(
      () =>
        'flex size-4.5 shrink-0 items-center justify-center rounded-full border border-input bg-background group-data-checked/radio:border-primary',
    );
  }
}
