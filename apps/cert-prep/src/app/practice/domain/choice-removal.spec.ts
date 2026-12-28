import { removableChoice } from './choice-removal';

describe('removableChoice', () => {
  const choices = ['A', 'B', 'C', 'D', 'E'];
  const seeds = Array.from(
    { length: 600 },
    (_, index) => `session-${index}:question`,
  );

  it('takes neither the right choice nor the one chosen last time', () => {
    const taken = new Set(
      seeds.map((seed) => removableChoice({ answer: 'D', choices }, 'B', seed)),
    );
    expect([...taken].sort()).toEqual(['A', 'C', 'E']);
  });

  it('takes each of the others about as often, so that its place says nothing', () => {
    const counts = new Map<string | null, number>();
    for (const seed of seeds) {
      const taken = removableChoice({ answer: 'D', choices }, 'B', seed);
      counts.set(taken, (counts.get(taken) ?? 0) + 1);
    }
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(150);
      expect(count).toBeLessThan(250);
    }
  });

  it('leaves two choices of three', () => {
    const question = { answer: 'A', choices: ['A', 'B', 'C'] };
    expect(removableChoice(question, 'B', 'x')).toBe('C');
  });

  it.each([
    ['two choices', ['A', 'B'], 'B'],
    ['two choices without the last mistake', ['A', 'C'], 'B'],
    ['two choices and an empty one', ['A', 'B', ' '], 'B'],
    ['two choices, one written twice', ['A', 'B', 'B '], 'B'],
    ['two choices, the right one written twice', ['A', 'A ', 'B'], 'C'],
  ])('takes nothing from %s', (_what, few, last) => {
    expect(removableChoice({ answer: 'A', choices: few }, last, 'x')).toBeNull();
  });

  it('never takes a second copy of the right choice', () => {
    const question = { answer: 'A', choices: ['A', 'A ', 'B', 'C'] };
    for (const seed of seeds.slice(0, 50)) {
      expect(removableChoice(question, 'B', seed)).toBe('C');
    }
  });

  it('takes nothing while the right answer is not known', () => {
    expect(removableChoice({ answer: null, choices }, 'B', 'x')).toBeNull();
  });
});
