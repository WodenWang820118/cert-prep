import { quoteBeyondQuestion } from './source-quote';

describe('quoteBeyondQuestion', () => {
  const question = '次の文の（　　）に入れるのに最もよいものを、１つ選びなさい。';

  it.each([
    ['the question itself', question],
    ['the question with its number and choices', `12 ${question}\n1 だけ 2 ほど`],
    ['other line breaks and spaces', '次の文の（ ）に入れるのに\r\n 最もよいものを、\n１つ選びなさい。'],
    ['other widths', '次の文の( )に入れるのに最もよいものを、1つ選びなさい。'],
  ])('leaves out a quote with %s', (_, excerpt) => {
    expect(quoteBeyondQuestion(excerpt, question)).toBeNull();
  });

  it('compares half-width kana with full-width kana', () => {
    expect(quoteBeyondQuestion('ボタンを押す。', 'ﾎﾞﾀﾝを押す。')).toBeNull();
  });

  it.each([
    ['says something else', '「ながらも」は、前の事柄と反対のことが続くときに使う。'],
    ['holds only a part of the question', '最もよいものを、１つ選びなさい。'],
  ])('keeps a quote as it is when it %s', (_, excerpt) => {
    expect(quoteBeyondQuestion(excerpt, question)).toBe(excerpt);
  });

  it('keeps nothing where there is nothing, and a quote without a question', () => {
    expect(quoteBeyondQuestion(null, question)).toBeNull();
    expect(quoteBeyondQuestion('Quote.', ' ')).toBe('Quote.');
  });
});
