import { mistake } from '../testing/practice.fixtures';
import {
  aiCanExplain,
  calendarDayLabel,
  mistakesBySource,
  reviewDays,
} from './index';

describe('reviewDays', () => {
  it.each([
    [0, ['next', 'later', 'later']],
    [1, ['done', 'next', 'later']],
    [2, ['done', 'done', 'next']],
  ])('after %i days done: %j', (done, states) => {
    const days = reviewDays({ review_days_done: done });

    expect(days.map(({ state }) => state)).toEqual(states);
    expect(days.map(({ interval }) => interval)).toEqual([1, 3, 7]);
  });
});

describe('calendarDayLabel', () => {
  const zone = process.env['TZ'];

  afterEach(() => {
    if (zone === undefined) delete process.env['TZ'];
    else process.env['TZ'] = zone;
  });

  it.each(['America/New_York', 'Asia/Taipei', 'Pacific/Kiritimati'])(
    'names the day the service gave, in the time zone %s',
    (timeZone) => {
      process.env['TZ'] = timeZone;
      expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(timeZone);

      expect(calendarDayLabel('2026-12-31', 'en')).toBe('Dec 31');
      expect(calendarDayLabel('2027-01-01', 'zh-Hant')).toBe('1月1日');
    },
  );
});

describe('mistakesBySource', () => {
  it('follows the sources, then the pages, and adds up how often a page was missed', () => {
    const groups = mistakesBySource(
      [
        mistake('none', { source_id: null, citation_page: null }),
        mistake('b-2', { source_id: 'b', citation_page: 2 }),
        mistake('a-9', { source_id: 'a', citation_page: 9, miss_count: 2 }),
        mistake('a-9-too', { source_id: 'a', citation_page: 9, miss_count: 3 }),
        mistake('a-unplaced', { source_id: 'a', citation_page: null }),
        mistake('a-1', { source_id: 'a', citation_page: 1 }),
      ],
      ['a', 'b'],
    );

    expect(
      groups.map(({ sourceId, places }) => [
        sourceId,
        places.map(({ missCount, wrongAnswers }) => [
          missCount,
          wrongAnswers.map(({ question_id }) => question_id),
        ]),
      ]),
    ).toEqual([
      ['a', [[1, ['a-1']], [5, ['a-9', 'a-9-too']], [1, ['a-unplaced']]]],
      ['b', [[1, ['b-2']]]],
      [null, [[1, ['none']]]],
    ]);
  });

  it('keeps the parts of a recording apart, in the order of the recording', () => {
    const part = (id: string, start: number) =>
      mistake(id, {
        citation_page: null,
        citation_start_ms: start,
        citation_end_ms: start + 1000,
      });

    const [{ places }] = mistakesBySource(
      [part('late', 60_000), part('early', 5_000)],
      [],
    );

    expect(places.map(({ wrongAnswers }) => wrongAnswers[0].question_id)).toEqual([
      'early',
      'late',
    ]);
  });
});

describe('aiCanExplain', () => {
  it.each([
    ['dictionary', 'zh-Hant', true],
    ['learner', 'zh-Hant', true],
    ['model', 'zh-Hant', false],
    [null, 'zh-Hant', false],
    ['dictionary', 'en', false],
    ['learner', 'en', false],
    ['model', 'en', false],
  ] as const)('of %s in %s: %s', (origin, language, offered) => {
    expect(aiCanExplain({ rationale_origin: origin }, language)).toBe(offered);
  });
});
