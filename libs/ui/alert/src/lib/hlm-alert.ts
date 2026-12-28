import { Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const alertVariants = cva(
  'm-0 flex w-full items-start gap-2 rounded-md px-4 py-3 text-base [&>app-icon]:mt-1',
  {
    variants: {
      variant: {
        info: 'bg-selected text-foreground [&>app-icon]:text-primary',
        attention: 'bg-attention-soft text-attention',
      },
    },
    defaultVariants: { variant: 'info' },
  },
);

type AlertVariants = VariantProps<typeof alertVariants>;

/**
 * A message in the page. The element keeps its own `role`: `alert` for what
 * needs the learner now, `status` for the rest.
 */
@Directive({
  selector: '[hlmAlert]',
  host: { 'data-slot': 'alert', '[attr.data-variant]': 'variant()' },
})
export class HlmAlert {
  public readonly variant = input<AlertVariants['variant']>('info');

  constructor() {
    classes(() => alertVariants({ variant: this.variant() }));
  }
}
