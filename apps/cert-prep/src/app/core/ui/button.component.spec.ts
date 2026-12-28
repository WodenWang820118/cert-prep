import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ButtonComponent } from './button.component';

@Component({
  imports: [ButtonComponent],
  template: `
    <button
      appButton
      type="submit"
      icon="lucideSave"
      aria-label="Save it"
      [busy]="busy()"
      [disabled]="disabled()"
      (click)="presses.set(presses() + 1)"
    >
      Save
    </button>
  `,
})
class HostComponent {
  readonly busy = signal(false);
  readonly disabled = signal(false);
  readonly presses = signal(0);
}

describe('ButtonComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      'button',
    ) as HTMLButtonElement;
    return { fixture, host: fixture.componentInstance, button };
  }

  it('keeps the type, label, text and click of its own element', () => {
    const { host, button } = render();

    button.click();

    expect(host.presses()).toBe(1);
    expect(button.type).toBe('submit');
    expect(button.getAttribute('aria-label')).toBe('Save it');
    expect(button.textContent?.trim()).toBe('Save');
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.querySelector('[data-icon="lucideSave"]')).not.toBeNull();
  });

  it('cannot be pressed while disabled', () => {
    const { fixture, host, button } = render();
    host.disabled.set(true);
    fixture.detectChanges();

    button.click();

    expect(button.disabled).toBe(true);
    expect(host.presses()).toBe(0);
  });

  it('shows a spinner and cannot be pressed while busy', () => {
    const { fixture, host, button } = render();
    host.busy.set(true);
    fixture.detectChanges();

    button.click();

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(
      button.querySelector('[data-icon="lucideLoaderCircle"]'),
    ).not.toBeNull();
    expect(button.querySelector('[data-icon="lucideSave"]')).toBeNull();
    expect(host.presses()).toBe(0);

    host.busy.set(false);
    fixture.detectChanges();
    button.click();
    expect(host.presses()).toBe(1);
  });
});
