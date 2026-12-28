import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { BrnRadio } from '@spartan-ng/brain/radio-group';

/**
 * One radio button of a group. A radio button that cannot be chosen marks its
 * label with `data-disabled`; a disabled group leaves the labels as they are.
 */
@Component({
  selector: 'hlm-radio',
  imports: [BrnRadio],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'data-slot': 'radio-group-item',
    '[attr.aria-labelledby]': 'null',
    '[attr.aria-describedby]': 'null',
  },
  template: `
    <brn-radio
      class="group/radio relative flex"
      [id]="inputId()"
      [inputStyles]="overCircle"
      [value]="value()"
      [disabled]="disabled()"
      [aria-labelledby]="ariaLabelledby()"
      [aria-describedby]="ariaDescribedby()"
    >
      <ng-content select="hlm-radio-indicator" ngProjectAs="[indicator]" />
    </brn-radio>
  `,
})
export class HlmRadio<T = unknown> {
  /** The native radio button lies unseen over the circle and takes its clicks. */
  protected readonly overCircle =
    'position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit';
  /** The id of the native radio button, for its label. */
  readonly inputId = input.required<string>();
  readonly value = input.required<T>();
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly ariaLabelledby = input<string | undefined>(undefined, {
    alias: 'aria-labelledby',
  });
  readonly ariaDescribedby = input<string | undefined>(undefined, {
    alias: 'aria-describedby',
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    effect(() => {
      element
        .closest('label')
        ?.setAttribute('data-disabled', String(this.disabled()));
    });
  }
}
