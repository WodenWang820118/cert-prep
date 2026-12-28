import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';
import { buttonVariants, type ButtonVariants } from '@spartan-ng/helm/button';
import { classes } from '@spartan-ng/helm/utils';
import { AppIconComponent } from './app-icon.component';
import type { AppIconName } from './app-icons';

/**
 * The app's one button, also for a link that looks like one. The element stays
 * the template's own, with its type, label and click handler. While `busy`, it
 * shows a spinner and cannot be pressed.
 */
@Component({
  selector: 'button[appButton], a[appButton]',
  imports: [AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.disabled]': '(disabled() || busy()) ? "" : null',
    '[attr.aria-busy]': 'busy() || null',
  },
  template: `
    @if (busy()) {
      <app-icon name="lucideLoaderCircle" [busy]="true" />
    } @else if (icon(); as name) {
      <app-icon [name]="name" />
    }
    <ng-content />
  `,
})
export class ButtonComponent {
  readonly variant = input<ButtonVariants['variant']>('plain');
  readonly size = input<ButtonVariants['size']>('default');
  readonly icon = input<AppIconName>();
  readonly busy = input(false);
  readonly disabled = input(false, { transform: booleanAttribute });

  constructor() {
    classes(() =>
      buttonVariants({ variant: this.variant(), size: this.size() }),
    );
  }
}
