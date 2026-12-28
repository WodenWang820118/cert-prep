import { booleanAttribute, Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/** The label of one native radio button, drawn as a row that can be pressed. */
@Directive({
  selector: 'label[appRadioRow]',
  host: { '[attr.data-selected]': 'selected() || null' },
})
export class RadioRowDirective {
  readonly selected = input(false, { transform: booleanAttribute });
  readonly unavailable = input(false, { transform: booleanAttribute });

  constructor() {
    classes(() => [
      'flex min-h-12 items-start gap-3 rounded-md border px-4 py-3 [&>input]:mt-0.5 [&>input]:shrink-0',
      this.unavailable()
        ? 'cursor-not-allowed border-border text-muted-foreground'
        : 'cursor-pointer hover:border-input',
      this.selected() ? 'border-primary bg-selected' : 'border-border',
    ]);
  }
}
