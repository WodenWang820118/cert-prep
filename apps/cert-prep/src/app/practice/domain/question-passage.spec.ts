import { questionPassage } from './question-passage';

describe('questionPassage', () => {
  const instruction = '問題10 次の文章を読んで、後の問いに答えなさい。';

  it('is the text the question was asked with', () => {
    expect(questionPassage({ passage: '猫は眠る。' }, undefined)).toEqual({
      text: '猫は眠る。',
    });
  });

  it('is missing in a group whose instruction speaks of a text', () => {
    expect(
      questionPassage(
        { passage: null },
        { item_kind: 'grouped_question', group_prompt: instruction },
      ),
    ).toEqual({ text: null });
  });

  it('is missing for a question that the page shows a text for', () => {
    const stored = { item_kind: 'about_a_text', group_prompt: null };

    expect(questionPassage({ passage: null }, stored)).toEqual({ text: null });
    expect(questionPassage({ passage: '猫は眠る。' }, stored)).toEqual({
      text: '猫は眠る。',
    });
  });

  it.each([
    // Sentences of their own, printed under one instruction.
    ['grouped_question', '問題5 次の文の（ ）に入れるのに最もよいものを選びなさい。'],
    ['grouped_question', null],
    ['vocabulary_single', instruction],
  ] as const)(
    'is none for a question about no text: %s, %s',
    (item_kind, group_prompt) => {
      expect(
        questionPassage({ passage: null }, { item_kind, group_prompt }),
      ).toBeNull();
    },
  );

  it('is no text when it is white space alone', () => {
    expect(questionPassage({ passage: ' \n\u3000' }, undefined)).toBeNull();
  });

  it('is none for a question that is no longer stored', () => {
    expect(questionPassage({ passage: null }, undefined)).toBeNull();
  });
});
