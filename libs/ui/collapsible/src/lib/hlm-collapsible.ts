import { Directive } from '@angular/core';
import { BrnCollapsible } from '@spartan-ng/brain/collapsible';

/** A part of a page that is folded until its trigger opens it. */
@Directive({
  selector: '[hlmCollapsible]',
  hostDirectives: [
    {
      directive: BrnCollapsible,
      inputs: ['expanded'],
      outputs: ['expandedChange'],
    },
  ],
  host: { 'data-slot': 'collapsible' },
})
export class HlmCollapsible {}
