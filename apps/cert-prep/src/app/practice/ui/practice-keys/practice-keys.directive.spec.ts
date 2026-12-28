import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PracticeKeysDirective } from './practice-keys.directive';

@Component({
  imports: [PracticeKeysDirective],
  template: `
    <main appPracticeKeys (choicePressed)="heard.push($event)" (enterPressed)="heard.push('enter')">
      <input type="radio" id="radio" /><input type="text" id="text" />
      <input type="number" id="number" /><textarea id="textarea"></textarea>
      <select id="select"></select><button id="button"><b id="inside"></b></button>
      <a href="#" id="link">Link</a><div role="dialog"><p id="dialog"></p></div>
    </main>
  `,
})
class KeysHost {
  readonly heard: (number | string)[] = [];
}

describe('PracticeKeysDirective', () => {
  function hear(target: string, key: string, init: KeyboardEventInit = {}) {
    const fixture = TestBed.createComponent(KeysHost);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    document.body.append(element);
    element
      .querySelector(`#${target}`)
      ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    fixture.destroy();
    return fixture.componentInstance.heard;
  }

  it('hears the numbers of the choices and Enter', () => {
    const heard = ['1', '9', '0', 'a', ' ', 'F1', 'Enter'].flatMap((key) => hear('radio', key));
    expect(heard).toEqual([1, 9, 'enter']);
  });

  it.each(['text', 'number', 'textarea', 'select', 'dialog'])('leaves the keys to a %s', (target) => {
    expect(hear(target, '1')).toEqual([]);
    expect(hear(target, 'Enter')).toEqual([]);
  });

  it.each(['button', 'inside', 'link'])('leaves Enter alone to a %s', (target) => {
    expect(hear(target, 'Enter')).toEqual([]);
    expect(hear(target, '2')).toEqual([2]);
  });

  it.each(['ctrlKey', 'altKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat'])(
    'ignores Enter with %s',
    (state) => {
      expect(hear('radio', 'Enter', { [state]: true })).toEqual([]);
    },
  );
});
