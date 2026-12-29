import { askedBlank } from './asked-blank';

describe('askedBlank', () => {
  it.each([
    ['41', '41'],
    ['（41）', '41'],
    ['４１）', '41'],
    [' 41． ', '41'],
    ['［ 41 ］', '41'],
  ])('is the number a question consists of: %s', (question, number) => {
    expect(askedBlank(question)).toBe(number);
  });

  it.each([
    '（41）に入る最もよいものはどれか。',
    '41 しか',
    '3 + 4 = ?',
    '100%',
    '3.5',
    '2026',
    '（　　）',
    '',
  ])('is none for anything else: %s', (question) => {
    expect(askedBlank(question)).toBeNull();
  });
});
