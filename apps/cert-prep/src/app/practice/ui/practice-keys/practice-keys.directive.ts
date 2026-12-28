import { Directive, output } from '@angular/core';

/** What has its own use for the keys: a field, a list, a dialog. */
const TAKES_KEYS =
  'input:not([type="radio"]), textarea, select, [contenteditable], [role="dialog"]';

/**
 * The keyboard of a question, wherever the focus is on the page: 1 to 9 for a
 * choice, Enter to send the answer or go on. `Enter` on a button or link stays
 * theirs. A held `Enter` does nothing, so that nobody runs past an explanation.
 */
@Directive({
  selector: '[appPracticeKeys]',
  host: { '(document:keydown)': 'handle($event)' },
})
export class PracticeKeysDirective {
  /** The number of the choice, from 1. */
  readonly choicePressed = output<number>();
  readonly enterPressed = output<void>();

  protected handle(event: KeyboardEvent): void {
    const modified =
      event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;
    const target = event.target instanceof Element ? event.target : null;
    if (modified || event.isComposing || target?.closest(TAKES_KEYS)) {
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      this.choicePressed.emit(Number(event.key));
    } else if (event.key === 'Enter') {
      this.handleEnter(event, target);
    }
  }

  private handleEnter(event: KeyboardEvent, target: Element | null): void {
    if (event.repeat) {
      event.preventDefault();
    } else if (!target?.closest('button, a')) {
      event.preventDefault();
      this.enterPressed.emit();
    }
  }
}
