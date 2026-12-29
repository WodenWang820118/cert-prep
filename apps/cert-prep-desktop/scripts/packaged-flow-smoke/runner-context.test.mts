import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright';

import {
  ACCEPTANCE_PRIVATE_SCREENSHOT_SELECTORS,
  ACCEPTANCE_REDACTION_STYLE,
  acceptancePrivacyMasks,
  packagedPythonVersionDetail,
  openMainPage,
} from './runner-context.mts';

test('acceptance screenshot privacy contract covers source, OCR, and generated content', () => {
  for (const selector of [
    '[aria-label="Selected source file upload status"]',
    '.workbench-preview-list',
    '[data-testid="question-card"]',
    '.practice-question-card',
    'app-mistake-list',
    'app-mistake-detail',
    '[data-testid="capture-result"]',
    'capture-workbench',
    '.capture-status',
    '.capture-result',
  ]) {
    assert.equal(
      (ACCEPTANCE_PRIVATE_SCREENSHOT_SELECTORS as readonly string[]).includes(selector),
      true,
    );
    assert.match(ACCEPTANCE_REDACTION_STYLE, new RegExp(escapeRegExp(selector), 'u'));
  }
  assert.match(ACCEPTANCE_REDACTION_STYLE, /\.workbench-file-name/u);
  assert.match(ACCEPTANCE_REDACTION_STYLE, /\.workbench-field select/u);
  assert.doesNotMatch(ACCEPTANCE_REDACTION_STYLE, /:text-/u);
});

test('acceptance masks the current Project source library card label', () => {
  const calls: Array<{
    kind: 'locator' | 'filter';
    selector?: string;
    hasText?: string | RegExp;
  }> = [];
  const locator = new RecordingLocator(calls);
  const page = {
    locator: (selector: string) => {
      calls.push({ kind: 'locator', selector });
      return locator;
    },
  } as unknown as Page;

  acceptancePrivacyMasks(page);

  assert.equal(
    calls.some(
      (call) =>
        call.kind === 'filter' &&
        call.hasText instanceof RegExp &&
        call.hasText.test('Project source library'),
    ),
    true,
  );
  // The library mask must stay specific: an unrelated workbench field (the
  // question count input) remains visible in the pixel contract.
  assert.equal(
    calls.some(
      (call) =>
        call.kind === 'filter' &&
        call.hasText instanceof RegExp &&
        call.hasText.test('Question count'),
    ),
    false,
  );
});

test('the Python version mask covers any packaged version and no other runtime detail', () => {
  const calls: Array<{
    kind: 'locator' | 'filter';
    selector?: string;
    hasText?: string | RegExp;
  }> = [];
  const page = new RecordingLocator(calls) as unknown as Page;

  packagedPythonVersionDetail(page);

  const pattern = calls.find((call) => call.kind === 'filter')?.hasText;
  assert.ok(pattern instanceof RegExp);
  for (const text of ['Python 3.9 / packaged', ' Python 3.14.6 / packaged ']) {
    assert.equal(pattern.test(text), true, text);
  }
  for (const text of [
    'Python 3.14.6 / development',
    'Python backend runtime is not installed.',
    'Python backend runtime is ready.',
    'deterministic local fake provider',
  ]) {
    assert.equal(pattern.test(text), false, text);
  }
});

class RecordingLocator {
  private readonly calls: Array<{
    kind: 'locator' | 'filter';
    selector?: string;
    hasText?: string | RegExp;
  }>;

  constructor(
    calls: Array<{
      kind: 'locator' | 'filter';
      selector?: string;
      hasText?: string | RegExp;
    }>,
  ) {
    this.calls = calls;
  }

  filter(options: { hasText?: string | RegExp }): this {
    this.calls.push({ kind: 'filter', hasText: options.hasText });
    return this;
  }

  locator(selector: string): this {
    this.calls.push({ kind: 'locator', selector });
    return this;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

test('a main page is found with its number, its due mistakes in words, or neither', async () => {
  const names: RegExp[] = [];
  const link = {
    getByRole: (_role: string, { name }: { name: string | RegExp }) => {
      if (name instanceof RegExp) names.push(name);
      return link;
    },
    click: async () => undefined,
  };
  await openMainPage(link as unknown as Page, 'Mistakes');

  const [mistakes] = names;
  for (const name of ['Mistakes', 'Mistakes 3', 'Mistakes, 3 to review today']) {
    assert.match(name, mistakes);
  }
  for (const name of ['Go to Mistakes', 'See mistakes', 'Mistakes in Chinese']) {
    assert.doesNotMatch(name, mistakes);
  }
});
