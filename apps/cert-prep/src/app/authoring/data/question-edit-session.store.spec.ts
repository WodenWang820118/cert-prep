import { TestBed } from '@angular/core/testing';
import { QuestionEditSessionStore } from './question-edit-session.store';
import { questionFixture } from './questions.store.spec-helpers';

describe('QuestionEditSessionStore', () => {
  const question = questionFixture({
    choices: ['12', '1', '3'],
    answer: '12',
  });

  function start(edited = question) {
    const store = TestBed.inject(QuestionEditSessionStore);
    store.startEdit(edited);
    return {
      type: (index: number, choice: string) =>
        store.setEditChoice(edited.id, [edited], index, choice),
      remove: (index: number) =>
        store.removeEditChoice(edited.id, [edited], index),
      choose: (answer: string) =>
        store.setEditAnswer(edited.id, [edited], answer),
      saved: () => {
        const { choices, answer } = store.updatePayload(edited);
        return { choices, answer };
      },
    };
  }

  it('keeps the right choice right while its text is corrected', () => {
    const editor = start();

    // On the way the text is that of another choice, and then none at all.
    for (const typed of ['1', '', '13']) editor.type(0, typed);

    expect(editor.saved()).toEqual({ choices: ['13', '1', '3'], answer: '13' });
  });

  it('leaves the answer alone when another choice is corrected', () => {
    const editor = start();

    editor.type(1, '12');
    editor.type(1, '14');

    expect(editor.saved().answer).toBe('12');
  });

  it('follows the choice the learner made the answer, also after a removal', () => {
    const editor = start();

    editor.choose('3');
    editor.remove(1);
    editor.type(1, '4');

    expect(editor.saved()).toEqual({ choices: ['12', '4'], answer: '4' });
  });

  it('makes no choice the answer when there was none', () => {
    const editor = start(
      questionFixture({ choices: ['A', ''], answer: null }),
    );

    editor.type(1, 'B');

    expect(editor.saved()).toEqual({ choices: ['A', 'B'], answer: null });
  });

  it('has no answer when the right choice was removed', () => {
    const editor = start();

    editor.remove(0);
    editor.type(0, '2');

    expect(editor.saved()).toEqual({ choices: ['2', '3'], answer: null });
  });
});
