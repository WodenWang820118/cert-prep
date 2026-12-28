import { Directive } from '@angular/core';
import { BrnCollapsibleTrigger } from '@spartan-ng/brain/collapsible';
import { classes } from '@spartan-ng/helm/utils';

/** The button that folds and unfolds; its icon points down while it is folded. */
@Directive({
  selector: 'button[hlmCollapsibleTrigger]',
  hostDirectives: [BrnCollapsibleTrigger],
  host: { 'data-slot': 'collapsible-trigger' },
})
export class HlmCollapsibleTrigger {
  constructor() {
    classes(() => '[&[data-state=open]_app-icon]:rotate-180');
  }
}
