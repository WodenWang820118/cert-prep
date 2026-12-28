import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/** Stands where content will be: says what is missing and what to do. */
@Directive({
  selector: '[hlmEmpty]',
  host: { 'data-slot': 'empty' },
})
export class HlmEmpty {
  constructor() {
    classes(
      () =>
        'm-0 grid w-full gap-1 rounded-md bg-muted p-4 text-base text-muted-foreground [&_h3]:m-0 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground [&_p]:m-0',
    );
  }
}
