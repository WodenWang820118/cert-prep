import { Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';
import { type VariantProps, cva } from 'class-variance-authority';

const badgeVariants = cva(
  'inline-flex w-fit max-w-full shrink-0 items-center rounded-md border px-2 py-0.5 text-sm font-normal whitespace-nowrap',
  {
    variants: {
      variant: {
        plain: 'border-border bg-background text-muted-foreground',
        active: 'border-transparent bg-selected text-primary',
        attention: 'border-transparent bg-attention-soft text-attention',
      },
    },
    defaultVariants: { variant: 'plain' },
  },
);

export type BadgeVariants = VariantProps<typeof badgeVariants>;

/**
 * A status text or a tag. The words carry the meaning; `active` marks work that
 * runs or is in use, `attention` what the learner has to look at.
 */
@Directive({
  selector: '[hlmBadge]',
  host: {
    'data-slot': 'badge',
    '[attr.data-variant]': 'variant()',
  },
})
export class HlmBadge {
  public readonly variant = input<BadgeVariants['variant']>('plain');

  constructor() {
    classes(() => badgeVariants({ variant: this.variant() }));
  }
}
