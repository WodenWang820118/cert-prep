import { Directive, input } from '@angular/core';
import { BrnTabsTrigger } from '@spartan-ng/brain/tabs';
import { classes } from '@spartan-ng/helm/utils';

@Directive({
  selector: '[hlmTabsTrigger]',
  exportAs: 'hlmTabsTrigger',
  hostDirectives: [
    {
      directive: BrnTabsTrigger,
      inputs: ['brnTabsTrigger: hlmTabsTrigger', 'disabled'],
    },
  ],
  host: { 'data-slot': 'tabs-trigger' },
})
export class HlmTabsTrigger {
  public readonly triggerFor = input.required<string>({
    alias: 'hlmTabsTrigger',
  });

  constructor() {
    classes(
      () =>
        'inline-flex min-h-9.5 cursor-pointer items-center justify-center gap-2 border-y-3 border-transparent px-4 text-base whitespace-nowrap text-foreground hover:bg-muted active:bg-pressed disabled:cursor-not-allowed disabled:text-muted-foreground data-active:border-b-primary data-active:font-semibold',
    );
  }
}
