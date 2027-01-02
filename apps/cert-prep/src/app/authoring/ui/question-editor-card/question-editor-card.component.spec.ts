import { TestBed } from '@angular/core/testing';
import type {
  QuestionEditorAction,
  QuestionEditorViewModel,
} from '../../domain';
import { QuestionEditorCardComponent } from './question-editor-card.component';

describe('QuestionEditorCardComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QuestionEditorCardComponent],
    });
  });

  it('renders question content, answer, rationale, and source evidence', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    fixture.componentRef.setInput('model', questionModel());
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Which answer is supported?');
    expect(text).toContain('The source supports A.');
    expect(text).toContain('Answer');
    expect(text).toContain('Page 3');
    expect(text).toContain('Relevant source excerpt.');
    expect(text).not.toContain('System-inferred answer');
  });

  it.each(['manual', 'source', null] as const)(
    'hides the AI-inferred badge when the key source is %s',
    (answerKeySource) => {
      const fixture = TestBed.createComponent(QuestionEditorCardComponent);
      fixture.componentRef.setInput('model', { ...questionModel(), answerKeySource });
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="ai-inferred-answer"]'),
      ).toBeNull();
    },
  );

  it('marks an AI-inferred key in the card metadata and beside the answer', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    fixture.componentRef.setInput('model', {
      ...questionModel(),
      answerKeySource: 'ai_inferred',
    });
    fixture.detectChanges();

    const badges = fixture.nativeElement.querySelectorAll(
      '[data-testid="ai-inferred-answer"]',
    );
    expect(badges).toHaveLength(2);
    expect(badges[0]?.textContent?.trim()).toBe('System-inferred answer');
    expect(badges[0]?.getAttribute('aria-description')).toBe(
      'The answer was inferred automatically, by the local AI model or a dictionary rule, and has not been confirmed. Check it against the source.',
    );
    expect(
      fixture.nativeElement.querySelector('.workbench-question-meta [data-testid="ai-inferred-answer"]'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('.workbench-rationale [data-testid="ai-inferred-answer"]'),
    ).not.toBeNull();
  });

  it('sends the learner to the source for blanks that were not read, and to the answer', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    const note = () =>
      [
        ...fixture.nativeElement.querySelectorAll('[data-testid="question-blanks-not-read"] p'),
      ].map((line) => (line as HTMLElement).textContent);
    const sentence =
      'The blanks of this question could not be read, so it does not show which of them is asked for; please look at the original file.';
    const show = (changes: Partial<QuestionEditorViewModel>) => {
      fixture.componentRef.setInput('model', { ...questionModel(), ...changes });
      fixture.detectChanges();
    };

    show({});
    expect(note()).toEqual([]);

    show({ blanksNotRead: true, answer: '' });
    expect(note()).toEqual([
      sentence,
      'When you know the answer, choose it under “Edit”, and you can practice the question.',
    ]);
    expect(fixture.nativeElement.textContent).toContain('No answer selected.');
    expect(fixture.nativeElement.textContent).toContain('Page 3');

    show({ blanksNotRead: true });
    expect(note()).toEqual([sentence]);
  });

  it('says this kind has no reliable answer when the row was read', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    fixture.componentRef.setInput('model', {
      ...questionModel(),
      question: '猫は ＿＿ ★ ＿＿ 寝る。',
      answer: '',
      blanksNotRead: false,
    });
    fixture.detectChanges();

    const note = [
      ...fixture.nativeElement.querySelectorAll('[data-testid="question-blanks-not-read"] p'),
    ].map((line) => (line as HTMLElement).textContent);
    expect(note).toEqual([
      'The AI model does not answer this kind of question reliably, so it has no answer yet.',
      'When you know the answer, choose it under “Edit”, and you can practice the question.',
    ]);
    expect(fixture.nativeElement.textContent).not.toContain('could not be read');
  });

  it('strips source ordinals in the choice list and answer while retaining letter labels', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    fixture.componentRef.setInput('model', {
      ...questionModel(), choices: ['１ からかって', '２ ためらって'], answer: '１ からかって',
    });
    fixture.detectChanges();

    const choices = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ol li'));
    expect(choices.map((choice) => choice.textContent?.replace(/\s+/g, ''))).toEqual(['Aからかって', 'Bためらって']);
    expect(fixture.nativeElement.textContent).not.toContain('１ からかって');
    expect(fixture.nativeElement.querySelector('.is-answer app-icon')).not.toBeNull();
  });

  it('keeps original choice values in the editor and answer selector', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    const model = editingQuestionModel();
    fixture.componentRef.setInput('model', {
      ...model,
      edit: { ...model.edit, question: model.question, rationale: model.rationale, choices: ['1. First', '2. Second'], answer: '1. First' },
    });
    const actions: QuestionEditorAction[] = [];
    fixture.componentInstance.action.subscribe((action) => actions.push(action));
    fixture.detectChanges();

    const selector = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(selector.options[1].textContent?.trim()).toBe('First');
    expect(selector.options[1].value).toBe('1. First');
    expect((fixture.nativeElement.querySelector('fieldset input') as HTMLInputElement).value).toBe('1. First');
    expect(selector.value).toBe('1. First');
    selector.value = '2. Second';
    selector.dispatchEvent(new Event('change'));
    expect(actions).toEqual([{ type: 'set-answer', value: '2. Second' }]);
  });

  it('shows that no answer is chosen while the choices are still empty', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    const model = editingQuestionModel();
    fixture.componentRef.setInput('model', {
      ...model,
      edit: { ...model.edit, choices: ['', ''], answer: '' },
    });
    fixture.detectChanges();

    const selector = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(selector.selectedIndex).toBe(0);
  });

  it('renders an editable card and emits typed edit actions', () => {
    const fixture = TestBed.createComponent(QuestionEditorCardComponent);
    const actions: QuestionEditorAction[] = [];
    fixture.componentRef.setInput('model', editingQuestionModel());
    fixture.componentInstance.action.subscribe((action) =>
      actions.push(action),
    );
    fixture.detectChanges();

    expect(
      (fixture.nativeElement.querySelector('input') as HTMLInputElement).value,
    ).toBe('Which answer is supported?');
    expect(
      (fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement)
        .value,
    ).toBe('The source supports A.');

    const questionInput = fixture.nativeElement.querySelector(
      'input',
    ) as HTMLInputElement;
    questionInput.value = 'Updated question';
    questionInput.dispatchEvent(new Event('input'));
    clickButton(fixture.nativeElement, 'Add choice');
    clickButton(fixture.nativeElement, 'Save');

    expect(actions).toEqual([
      { type: 'set-question', value: 'Updated question' },
      { type: 'add-choice' },
      { type: 'save' },
    ]);
  });
});

function questionModel(): QuestionEditorViewModel {
  return {
    id: 'question-1',
    fieldPrefix: 'question-question-1',
    contentLanguage: 'ja',
    question: 'Which answer is supported?',
    choices: ['A', 'B'],
    answer: 'A',
    rationale: 'The source supports A.',
    citationPage: 3,
    sourceExcerpt: 'Relevant source excerpt.',
    isEditing: false,
    edit: null,
    saveBusy: false,
    answerKeySource: null,
    blanksNotRead: false,
  };
}

function editingQuestionModel(): QuestionEditorViewModel {
  return {
    ...questionModel(),
    isEditing: true,
    edit: {
      question: 'Which answer is supported?',
      choices: ['A', 'B'],
      answer: 'A',
      rationale: 'The source supports A.',
    },
  };
}

function clickButton(root: HTMLElement, label: string): void {
  const button = Array.from(root.querySelectorAll('button')).find((candidate) =>
    candidate.textContent?.includes(label),
  );
  expect(button).not.toBeUndefined();
  button?.click();
}
