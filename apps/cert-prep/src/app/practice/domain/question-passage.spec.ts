import { passageParagraphs, questionPassage } from './question-passage';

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

  it('is none for a question that is no longer stored', () => {
    expect(questionPassage({ passage: null }, undefined)).toBeNull();
  });
});

describe('passageParagraphs', () => {
  it('joins the lines the page broke, and keeps a line that is not full', () => {
    expect(
      passageParagraphs(
        [
          '庭の話',
          '朝の庭には、だれもいない時間がある。水をまくと',
          '土のにおいがして、葉の先から順に光りはじめる。',
          'それを見ている。',
          '昼になると、鳥が来る。',
        ].join('\n'),
      ),
    ).toEqual([
      '庭の話',
      '朝の庭には、だれもいない時間がある。水をまくと土のにおいがして、葉の先から順に光りはじめる。それを見ている。',
      '昼になると、鳥が来る。',
    ]);
  });

  it('puts the mark of a note back into its sentence, and each note on its own', () => {
    expect(
      passageParagraphs(
        [
          '山の上には仙人のような人が住んでいて、ふもとの',
          '（注1）',
          '村まで下りてくることは、めったにないという。',
          '（注1）仙人：山に住み、世の中と離れて生きる人',
          '（注2）ふもと：山の下のほう',
        ].join('\n'),
      ),
    ).toEqual([
      '山の上には仙人のような人が住んでいて、ふもとの（注1）村まで下りてくることは、めったにないという。',
      '（注1）仙人：山に住み、世の中と離れて生きる人',
      '（注2）ふもと：山の下のほう',
    ]);
  });

  it('goes on after a line that breaks at the mark of a note', () => {
    expect(
      passageParagraphs(
        [
          '読み終えた人は、もう一度だけ暗くて静かな書架',
          '（注2）に戻って、同じ本を探しはじめる。その本は（',
          '注3）見つからない。',
        ].join('\n'),
      ),
    ).toEqual([
      '読み終えた人は、もう一度だけ暗くて静かな書架（注2）に戻って、同じ本を探しはじめる。その本は（注3）見つからない。',
    ]);
  });

  it('separates words in Latin letters', () => {
    expect(
      passageParagraphs(
        'Nobody is in the garden in the early morning,\nbefore the birds come down.\nThen it is loud.',
      ),
    ).toEqual([
      'Nobody is in the garden in the early morning, before the birds come down.',
      'Then it is loud.',
    ]);
  });

  it.each([
    ['paragraphs somebody typed', ['あ'.repeat(90), 'い'.repeat(89)]],
    ['a list of short lines', ['月曜日：書道', '火曜日：茶道', '水曜日：花']],
  ])('leaves %s as they are', (_, lines) => {
    expect(passageParagraphs(lines.join('\n\n'))).toEqual(lines);
  });
});
