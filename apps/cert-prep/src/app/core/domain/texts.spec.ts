import { TestBed } from '@angular/core/testing';
import { AUTHORING_TEXTS } from '../../authoring/domain';
import { CAPTURE_TEXTS } from '../../capture/domain';
import { PRACTICE_TEXTS } from '../../practice/domain';
import { PROJECTS_TEXTS } from '../../projects/domain';
import { RUNTIME_TEXTS } from '../../runtime/domain';
import { SOURCE_LIBRARY_TEXTS } from '../../source-library/domain';
import { CORE_TEXTS } from './core.texts';
import {
  CURRENT_LANGUAGE,
  defineTexts,
  injectTexts,
  messageSignal,
  withMessages,
} from './texts';

const CATALOGUES = {
  authoring: AUTHORING_TEXTS,
  capture: CAPTURE_TEXTS,
  core: CORE_TEXTS,
  practice: PRACTICE_TEXTS,
  projects: PROJECTS_TEXTS,
  runtime: RUNTIME_TEXTS,
  'source-library': SOURCE_LIBRARY_TEXTS,
};

/** Words of the implementation that say nothing to a learner. */
const INTERNAL_WORDS =
  /chunk|schema|session|preflight|provider|payload|stream|OCR|runtime|backend/i;

describe('texts', () => {
  const greeting = defineTexts({ hello: 'Hello' }, { hello: '你好' });

  it('follow the language on screen', () => {
    const texts = TestBed.runInInjectionContext(() => injectTexts(greeting));
    expect(texts().hello).toBe('Hello');

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');

    expect(texts().hello).toBe('你好');
  });

  it('reword a kept message when the language changes, but not a text from outside', () => {
    const texts = TestBed.runInInjectionContext(() => injectTexts(greeting));
    const message = messageSignal();
    expect(message()).toBeNull();

    message.set(() => texts().hello);
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(message()).toBe('你好');

    message.set('Said by the service');
    expect(message()).toBe('Said by the service');
  });

  it('reword the messages of a kept record and of a kept error', () => {
    const texts = TestBed.runInInjectionContext(() => injectTexts(greeting));
    const record = withMessages(
      { id: 1 },
      { detail: () => texts().hello, error: 'Said by the service' },
    );
    const error = withMessages(new Error(), { message: () => texts().hello });
    expect(record).toEqual({
      id: 1,
      detail: 'Hello',
      error: 'Said by the service',
    });

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');

    expect(record.detail).toBe('你好');
    expect(error.message).toBe('你好');
  });

  it('count one thing in the singular in English', () => {
    const { session, summaryPage } = PRACTICE_TEXTS.en;

    expect(session.selectedSourceQuestions(1)).toBe('1 question in selected source');
    expect(session.availableQuestions(1)).toBe('1 question available');
    expect(session.availableQuestions(2)).toBe('2 questions available');
    expect(session.sourceOption('guide.pdf', 1)).toBe('guide.pdf - 1 question');
    expect(summaryPage.misses(1)).toBe('1 miss');
    expect(summaryPage.misses(2)).toBe('2 misses');
    expect(summaryPage.retryQuestions(1)).toBe('Retry 1 question');
    expect(RUNTIME_TEXTS.en.update.applying('the local service', 1)).toContain(
      '(about 1 second)',
    );
    expect(SOURCE_LIBRARY_TEXTS.en.filesSelected(1)).toBe('1 file selected');
  });

  it('leave out the page of a passage that has none', () => {
    const { en, 'zh-Hant': zhHant } = SOURCE_LIBRARY_TEXTS;

    expect(en.evidence.location(3, 2)).toBe('Page 3 · Evidence 2');
    expect(en.evidence.location(null, 2)).toBe('Evidence 2');
    expect(zhHant.evidence.location(null, 2)).toBe('第 2 段');
  });

  it('do not say in Chinese that an engine is missing when it may be broken', () => {
    const text = CAPTURE_TEXTS['zh-Hant'].requirementUnavailable(
      '文字辨識',
      'The engine failed its check.',
    );

    expect(text).toBe('文字辨識目前無法使用，可能尚未安裝，或安裝後無法執行。');
  });

  it.each(Object.entries(CATALOGUES))(
    'of %s are complete Chinese without internal words',
    (_context, catalogue) => {
      const texts = plainTexts(catalogue['zh-Hant']);

      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) {
        expect(text.trim()).not.toBe('');
        expect(text).not.toMatch(INTERNAL_WORDS);
      }
    },
  );
});

function plainTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null
    ? Object.values(value).flatMap(plainTexts)
    : [];
}
