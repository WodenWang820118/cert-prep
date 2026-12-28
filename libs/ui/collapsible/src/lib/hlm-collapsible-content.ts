import { Directive } from '@angular/core';
import { BrnCollapsibleContent } from '@spartan-ng/brain/collapsible';
import { classes } from '@spartan-ng/helm/utils';

/** What the trigger opens; hidden from everybody while it is folded. */
@Directive({
  selector: '[hlmCollapsibleContent]',
  hostDirectives: [BrnCollapsibleContent],
  host: { 'data-slot': 'collapsible-content' },
})
export class HlmCollapsibleContent {
  constructor() {
    classes(() => 'data-[state=closed]:hidden');
  }
}
