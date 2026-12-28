import { afterRenderEffect } from '@angular/core';

/**
 * A button loses the focus while it is disabled for the work it started. Once
 * that has ended and nothing else took the focus, the button has it again.
 * To be called where a component is made.
 */
export function returnFocusAfter(
  isBusy: () => boolean,
  button: () => HTMLElement | null | undefined,
): void {
  let wasBusy = false;
  afterRenderEffect(() => {
    const busy = isBusy();
    if (wasBusy && !busy && document.activeElement === document.body) {
      button()?.focus();
    }
    wasBusy = busy;
  });
}
