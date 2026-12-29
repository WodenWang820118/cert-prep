import {
  afterNextRender,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * Makes a part of the page a named stop of the Tab key while it scrolls by
 * itself, so that the keyboard can scroll it also when nothing in it takes the
 * focus, as in a graded question. A browser does so only for a part without
 * anything that a script can focus. While all of it is in view it is no stop.
 */
@Directive({
  selector: '[appScrollStop]',
  host: {
    '[attr.tabindex]': 'scrolls() ? 0 : null',
    '[attr.role]': "scrolls() ? 'region' : null",
    '[attr.aria-label]': 'scrolls() ? name() : null',
  },
})
export class ScrollStopDirective {
  /** What a screen reader calls it. */
  readonly name = input.required<string>({ alias: 'appScrollStop' });

  protected readonly scrolls = signal(false);

  constructor() {
    // The DOM of the unit tests has no sizes to observe.
    if (typeof ResizeObserver === 'undefined') return;
    const part = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const sizes = new ResizeObserver(() => {
      this.scrolls.set(
        getComputedStyle(part).overflowY === 'auto' &&
          part.scrollHeight > part.clientHeight,
      );
    });
    // What it holds can grow while its own size stays.
    afterNextRender(() => {
      for (const sized of [part, ...part.children]) sizes.observe(sized);
    });
    inject(DestroyRef).onDestroy(() => sizes.disconnect());
  }
}
