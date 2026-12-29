import { TestBed } from '@angular/core/testing';
import type { AnswerSheetColumn } from '../../domain';
import { AnswerSheetComponent } from './answer-sheet.component';

describe('AnswerSheetComponent', () => {
  it('names each question with its state and opens the ones within reach', () => {
    const columns: AnswerSheetColumn[] = [
      { number: 1, blank: null, state: 'right', marks: ['right', 'empty'], shown: false, reachable: true },
      { number: 2, blank: null, state: 'wrong', marks: ['empty', 'wrong', 'empty'], shown: true, reachable: true },
      { number: 3, blank: '41', state: 'open', marks: ['chosen', 'empty'], shown: false, reachable: true },
      { number: 4, blank: null, state: 'open', marks: ['empty', 'empty'], shown: false, reachable: false },
    ];
    const fixture = TestBed.createComponent(AnswerSheetComponent);
    fixture.componentRef.setInput('columns', columns);
    const opened: number[] = [];
    fixture.componentInstance.questionOpened.subscribe((number) => opened.push(number));
    fixture.detectChanges();
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    );

    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Question 1, correct',
      'Question 2, not correct',
      'Question 3, blank 41, not answered yet',
      'Question 4, not answered yet',
    ]);
    expect(buttons.map((button) => button.getAttribute('aria-current'))).toEqual([null, 'true', null, null]);
    expect(buttons.map((button) => button.querySelectorAll('i').length)).toEqual([2, 3, 2, 2]);
    expect(buttons[1].querySelectorAll('i')[1].className).toBe('is-wrong');

    for (const button of buttons) button.click();
    expect(opened).toEqual([1, 2, 3]);
  });
});
