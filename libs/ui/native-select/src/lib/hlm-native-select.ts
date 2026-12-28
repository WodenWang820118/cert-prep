import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/**
 * The look of a native `<select>`. The generated part wraps the element in a
 * component; this directive keeps the options, the value binding and the label
 * where the template has them.
 */
@Directive({
  selector: 'select[hlmNativeSelect]',
  host: { 'data-slot': 'native-select' },
})
export class HlmNativeSelect {
  constructor() {
    classes(
      () =>
        'min-h-9.5 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base text-foreground disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground',
    );
  }
}
