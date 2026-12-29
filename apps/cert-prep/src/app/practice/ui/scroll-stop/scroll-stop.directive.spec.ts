import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ScrollStopDirective } from './scroll-stop.directive';

@Component({
  imports: [ScrollStopDirective],
  template: `<div style="overflow-y: auto" appScrollStop="Question"><p>Text</p></div>`,
})
class HostComponent {}

describe('ScrollStopDirective', () => {
  let measure: () => void;

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('is a named stop of the Tab key only while the part scrolls', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const part: HTMLElement = fixture.nativeElement.firstElementChild;
    const stop = (contentHeight: number) => {
      vi.spyOn(part, 'scrollHeight', 'get').mockReturnValue(contentHeight);
      vi.spyOn(part, 'clientHeight', 'get').mockReturnValue(300);
      measure();
      fixture.detectChanges();
      return ['tabindex', 'role', 'aria-label'].map((name) => part.getAttribute(name));
    };

    expect(stop(300)).toEqual([null, null, null]);
    expect(stop(301)).toEqual(['0', 'region', 'Question']);
    expect(stop(200)).toEqual([null, null, null]);
  });
});
