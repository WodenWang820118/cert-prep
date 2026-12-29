import { TestBed } from '@angular/core/testing';
import type { PracticeSessionQuestion, ShownQuestion } from '../../domain';
import {
  practiceAttempt,
  practiceQuestion,
} from '../../testing/practice.fixtures';
import { PracticeQuestionComponent } from './practice-question.component';

/** Through the question also its choices, the explanation and the quote. */
describe('PracticeQuestionComponent', () => {
  function render(shown: Partial<ShownQuestion>, selectedAnswer = '', citation: string | null = null) {
    const fixture = TestBed.createComponent(PracticeQuestionComponent);
    fixture.componentRef.setInput('shown', {
      number: 1,
      total: 2,
      question: practiceQuestion('one'),
      attempt: null,
      ...shown,
    });
    fixture.componentRef.setInput('selectedAnswer', selectedAnswer);
    fixture.componentRef.setInput('contentLanguage', 'ja');
    fixture.componentRef.setInput('citation', citation);
    const answers: string[] = [];
    fixture.componentInstance.answerSelected.subscribe((answer) => answers.push(answer));
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const rows = Array.from(element.querySelectorAll('label'));
    const marks = rows.map((row) => row.querySelector('strong')?.textContent ?? null);
    const status = element.querySelector('[role="status"]')?.textContent?.trim();
    return { fixture, element, rows, marks, answers, status };
  }

  it('asks without giving the answer away', () => {
    const { element, rows, marks, answers, status } = render({}, 'B', 'domain.pdf');
    expect(element.textContent).toContain('Question 1 of 2');
    expect(element.textContent).not.toContain('Because A is cited.');
    expect(element.querySelector('figure')).toBeNull();
    expect(status).toBe('');
    expect(marks).toEqual([null, null]);
    expect(rows.map((row) => row.querySelector('input')?.checked)).toEqual([false, true]);

    rows[0].querySelector('input')?.click();
    expect(answers).toEqual(['A']);
  });

  it('names the chosen and the right answer and explains it', () => {
    const { element, rows, marks, status } = render(
      { attempt: practiceAttempt('one', 'B') },
      '',
      'domain.pdf, Page 1',
    );
    expect(status).toBe('Not correct');
    expect(marks).toEqual(['Correct answer', 'Your answer']);
    expect(rows.map((row) => row.querySelector('input')?.disabled)).toEqual([true, true]);
    expect(element.textContent).toContain('Because A is cited.');
    expect(element.querySelector('figcaption')?.textContent).toBe('domain.pdf, Page 1');
    expect(element.querySelector('blockquote')?.textContent).toBe('Source excerpt.');
    expect(element.querySelector('blockquote')?.lang).toBe('ja');
  });

  it('does not call a wrong answer right when the key was corrected meanwhile', () => {
    const { marks, status } = render({
      attempt: { ...practiceAttempt('one', 'A'), is_correct: false },
    });
    expect(status).toBe('Not correct');
    expect(marks).toEqual(['Your answer', null]);
  });

  it('marks one answer that is chosen and right', () => {
    const { marks, status } = render({ attempt: practiceAttempt('one', 'A') });
    expect(status).toBe('Correct');
    expect(marks).toEqual(['Your answer, correct', null]);
  });

  it('leaves out an explanation and an excerpt that are missing', () => {
    const { element } = render({
      question: practiceQuestion('one', {
        rationale: null,
        rationale_origin: null,
        source_excerpt: null,
      }),
      attempt: practiceAttempt('one', 'A'),
    });
    expect(fold(element)).toBeNull();
    expect(element.querySelector('figure')).toBeNull();
    expect(element.querySelector('app-answer-explanation')?.textContent?.trim()).toBe('Correct');
  });

  it('leaves out an excerpt that repeats the question, but not the place', () => {
    const { element } = render(
      {
        question: practiceQuestion('one', {
          source_excerpt: '1. Question\none A B',
        }),
        attempt: practiceAttempt('one', 'B'),
      },
      '',
      'domain.pdf, Page 1',
    );
    expect(element.querySelector('blockquote')).toBeNull();
    expect(element.querySelector('figure')?.textContent?.trim()).toBe('domain.pdf, Page 1');
  });

  const graded = (id: string, overrides: Partial<PracticeSessionQuestion> = {}) => ({
    question: practiceQuestion(id, overrides),
    attempt: practiceAttempt(id, 'A'),
  });
  const fold = (element: HTMLElement) => element.querySelector('button');

  it.each(['learner', 'dictionary'] as const)(
    'shows the source before an explanation of the %s, which stays open',
    (origin) => {
      const { element } = render(graded('one', { rationale_origin: origin }));
      expect(fold(element)).toBeNull();
      const text = element.querySelector('app-answer-explanation')?.textContent ?? '';
      expect(text.indexOf('Source excerpt.')).toBeGreaterThan(-1);
      expect(text.indexOf('Because A is cited.')).toBeGreaterThan(text.indexOf('Source excerpt.'));
    },
  );

  it.each(['model', null] as const)(
    'folds an explanation of the origin %s below the source, under its name',
    (origin) => {
      const { fixture, element } = render(graded('one', { rationale_origin: origin }));
      const control = fold(element);
      expect(control?.textContent?.trim()).toBe('Explanation written by AI');
      expect(control?.getAttribute('aria-expanded')).toBe('false');
      const folded = element.querySelector(`#${control?.getAttribute('aria-controls')}`);
      expect(folded?.textContent).toBe('Because A is cited.');
      expect(folded?.hasAttribute('inert')).toBe(true);
      expect(
        element.querySelector('figure')?.compareDocumentPosition(control as Node),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

      control?.click();
      fixture.detectChanges();
      expect(control?.getAttribute('aria-expanded')).toBe('true');
      expect(folded?.hasAttribute('inert')).toBe(false);
    },
  );

  it('folds the explanation again for each question, also from one graded to the next', () => {
    const { fixture, element } = render(graded('one', { rationale_origin: 'model' }));
    fold(element)?.click();
    fixture.detectChanges();
    expect(fold(element)?.getAttribute('aria-expanded')).toBe('true');

    const other = { number: 2, total: 2, ...graded('two', { rationale_origin: 'model' }) };
    fixture.componentRef.setInput('shown', other);
    fixture.detectChanges();
    expect(fold(element)?.getAttribute('aria-expanded')).toBe('false');
  });

  it('hides source ordinals but keeps the exact original answer', () => {
    const { rows, answers } = render({
      question: practiceQuestion('one', { choices: ['1. 日時', '2. 場所'], answer: '1. 日時' }),
    });
    expect(rows.map((row) => row.textContent?.trim())).toEqual(['1日時', '2場所']);
    rows[1].querySelector('input')?.click();
    expect(answers).toEqual(['2. 場所']);
  });

  it.each([
    ['ai_inferred', 1],
    ['manual', 0],
    ['source', 0],
    [null, 0],
  ])('marks a graded answer whose key source is %s %i times', (source, count) => {
    const question = practiceQuestion('one', { answer_key_source: source });
    const badge = '[data-testid="ai-inferred-answer"]';
    expect(render({ question }).element.querySelectorAll(badge)).toHaveLength(0);
    const graded = render({ question, attempt: practiceAttempt('one', 'A') });
    expect(graded.element.querySelectorAll(badge)).toHaveLength(count);
  });

  it('says that a question is gone', () => {
    const { element, rows } = render({ question: null });
    expect(element.querySelector('h1')?.textContent).toBe('This question is no longer available.');
    expect(rows).toHaveLength(0);
  });
});
