import { Directive } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/**
 * The label of a control. A label around a whole `hlm-field` is a row that can
 * be pressed, and shows whether its radio button is chosen.
 */
@Directive({
  selector: 'label[hlmFieldLabel]',
  host: { 'data-slot': 'field-label' },
})
export class HlmFieldLabel {
  constructor() {
    classes(() => [
      'has-[>[data-slot=field]]:block has-[>[data-slot=field]]:cursor-pointer has-[>[data-slot=field]]:rounded-md has-[>[data-slot=field]]:border border-border hover:border-input',
      '*:data-[slot=field]:min-h-12 *:data-[slot=field]:px-4 *:data-[slot=field]:py-2',
      'has-[[data-checked=true]]:border-primary has-[[data-checked=true]]:hover:border-primary has-[[data-checked=true]]:bg-selected',
      'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
      'data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-muted-foreground data-[disabled=true]:hover:border-border',
    ]);
  }
}
