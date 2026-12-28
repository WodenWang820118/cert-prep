import { Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const FILLED_WHEN_DISABLED =
  'disabled:border-border disabled:bg-muted disabled:text-muted-foreground';

export const buttonVariants = cva(
  'inline-flex min-h-9.5 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border text-base whitespace-nowrap select-none disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        main: [
          'border-primary bg-primary font-semibold text-primary-foreground [&:not(:disabled):active]:bg-primary-pressed [&:not(:disabled):hover]:bg-primary-pressed',
          FILLED_WHEN_DISABLED,
        ],
        plain: [
          'border-input bg-background text-foreground [&:not(:disabled):hover]:bg-muted [&:not(:disabled):active]:bg-pressed',
          FILLED_WHEN_DISABLED,
        ],
        link: 'border-transparent bg-transparent text-primary underline underline-offset-3 disabled:text-muted-foreground disabled:no-underline [&:not(:disabled):active]:text-primary-pressed [&:not(:disabled):hover]:text-primary-pressed',
        danger: [
          'border-attention bg-background text-attention [&:not(:disabled):hover]:bg-attention-soft [&:not(:disabled):active]:bg-pressed',
          FILLED_WHEN_DISABLED,
        ],
      },
      size: {
        default: 'px-4',
        icon: 'w-9.5 px-0',
      },
    },
    compoundVariants: [{ variant: 'link', size: 'default', class: 'px-0' }],
    defaultVariants: { variant: 'plain', size: 'default' },
  },
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;

/** The look of a button inside `libs/ui`; the app uses its `appButton`. */
@Directive({
  selector: 'button[hlmBtn]',
  host: { 'data-slot': 'button' },
})
export class HlmButton {
  public readonly variant = input<ButtonVariants['variant']>('plain');
  public readonly size = input<ButtonVariants['size']>('default');

  constructor() {
    classes(() =>
      buttonVariants({ variant: this.variant(), size: this.size() }),
    );
  }
}
