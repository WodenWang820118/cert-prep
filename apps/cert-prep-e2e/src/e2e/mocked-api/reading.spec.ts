// Questions about a passage against the mocked API: read and answered with the
// keyboard alone and reviewed the next day, in Chinese, and in a narrow window.
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { SourceRead } from '@cert-prep/api';
import { openMistakes, openPractice } from '../support/app-shell';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
  type CompleteQuestion,
  type MockCertPrepApi,
} from '../support/mock-api';
import {
  chosenMistake,
  comeBackAfterDays,
  createWorkspaceWithUploadedSource,
  seedMockApiConfig,
  wrongChoiceForQuestion,
} from '../support/practice-flow';
import { clozePassage, longPassage } from '../support/reading-questions';

const ABOUT_A_PASSAGE = 'This question is about a passage.';

async function openWorkspace(page: Page): Promise<MockCertPrepApi> {
  const api = await installMockCertPrepApi(page, { readingQuestions: true });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  const question = readingQuestionsOf(api)[2];
  await createWorkspaceWithUploadedSource(page, api, {
    source: readingSourceOf(api),
    question: { ...question, source_excerpt: question.source_excerpt ?? '' },
  });
  return api;
}

function readingSourceOf(api: MockCertPrepApi): SourceRead {
  const source = api.sources.find(({ id }) => id === 'source-reading');
  if (source === undefined) throw new Error('The mock has no reading source.');
  return source;
}

/** The six reading questions in the order of their source. */
function readingQuestionsOf(api: MockCertPrepApi): readonly CompleteQuestion[] {
  return api.playableQuestionsForSource('source-reading');
}

async function startReading(page: Page): Promise<void> {
  await openPractice(page);
  await page.getByRole('radio', { name: 'One source' }).check();
  await page
    .getByRole('combobox', { name: 'Source', exact: true })
    .selectOption('source-reading');
  await page.getByRole('button', { name: 'Start practice' }).click();
}

function passageOf(page: Page, name = 'Passage'): Locator {
  return page.getByRole('region', { name, exact: true });
}

const scrollTop = (box: Locator) => box.evaluate((element) => element.scrollTop);

/** The key that chooses an answer: its place among the choices. */
function keyOf(question: CompleteQuestion, answer: string): string {
  return String(question.choices.indexOf(answer) + 1);
}

async function tabTo(page: Page, target: Locator, key = 'Tab'): Promise<void> {
  await expect(target).toBeVisible();
  for (let step = 0; step < 14; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

async function answerByKey(
  page: Page,
  question: CompleteQuestion,
  answer = question.answer,
): Promise<void> {
  await page.keyboard.press(keyOf(question, answer));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText(
    answer === question.answer ? /^\s*Correct/ : 'Not correct',
  );
}

test('reads one passage for three questions with the keyboard alone, and again the next day', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const [blank41, blank42, first, second, third, withoutPassage] =
    readingQuestionsOf(api);
  await startReading(page);
  const heading = page.getByRole('heading', { level: 1 });
  const box = passageOf(page);

  await expect(heading).toHaveText('Blank 41');
  await expect(box.locator('p')).toHaveText([...clozePassage]);
  await answerByKey(page, blank41);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('Blank 42');
  await expect(
    page.getByRole('button', { name: 'Question 1, blank 41, correct' }),
  ).toBeVisible();
  await answerByKey(page, blank42);
  await page.keyboard.press('Enter');

  // The passage and the choices are on the screen together.
  await expect(heading).toHaveText(first.question);
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(
    `Question 3 of 6 ${ABOUT_A_PASSAGE}`,
  );
  await expect(box.locator('p')).toHaveText([...longPassage]);
  await expect(box.locator('[lang]')).toHaveAttribute('lang', 'ja');
  await expect(box).toBeInViewport({ ratio: 1 });
  await expect(page.locator('app-choice-list')).toBeInViewport({ ratio: 1 });
  const [text, question] = await Promise.all([
    box.boundingBox(),
    page.locator('app-practice-question').boundingBox(),
  ]);
  expect((text?.x ?? 0) + (text?.width ?? 0)).toBeLessThan(question?.x ?? 0);

  await tabTo(page, box, 'Shift+Tab');
  await page.keyboard.press('PageDown');
  await expect.poll(() => scrollTop(box)).toBeGreaterThan(100);
  await page.keyboard.press('End');
  const end = await box.evaluate(
    ({ scrollHeight, clientHeight }) => scrollHeight - clientHeight,
  );
  await expect.poll(() => scrollTop(box)).toBeCloseTo(end, -1);
  const place = await scrollTop(box);

  // The keys of the question work while the passage has the focus.
  const wrong = wrongChoiceForQuestion(first);
  await answerByKey(page, first, wrong);
  await expect(page.getByRole('button', { name: 'Next question' })).toBeFocused();
  await expect(box).toBeInViewport({ ratio: 1 });
  expect(await scrollTop(box)).toBeCloseTo(place, -1);
  await page.keyboard.press('Enter');

  await expect(heading).toHaveText(second.question);
  await expect(heading).toBeFocused();
  await expect(page.getByText('Question 4 of 6')).toBeInViewport({ ratio: 1 });
  expect(await scrollTop(box)).toBeCloseTo(place, -1);
  await answerByKey(page, second);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(third.question);
  await answerByKey(page, third);
  await page.keyboard.press('Enter');

  await expect(heading).toHaveText(withoutPassage.question);
  await expect(box).toHaveCount(0);
  await expect(page.locator('app-passage')).toContainText(
    'The passage of this question could not be read; please look at the original file.',
  );
  await expect(page.locator('app-passage')).toContainText(
    'jlpt-n1-passages.pdf, Page 4',
  );
  await answerByKey(page, withoutPassage);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('5 of 6 correct');

  await comeBackAfterDays(page, api, 1);
  await openMistakes(page);
  await expect(chosenMistake(page)).toHaveText(first.question);
  await expect(box).toBeHidden();
  const show = page.getByRole('button', { name: 'Show the passage' });
  await tabTo(page, show);
  await page.keyboard.press('Enter');
  await expect(box).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await expect(page.getByRole('button', { name: 'Hide the passage' })).toBeVisible();
  // Reading the text again is no look at the answer.
  expect(api.answerLooks()).toEqual([]);
  await expect(page.getByRole('button', { name: 'Show the answer' })).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: 'Start review' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(first.question);
  await expect(box.locator('p')).toHaveText([...longPassage]);
  expect(await scrollTop(box)).toBe(0);
  await answerByKey(page, first);
  await expect(page.getByRole('status')).toContainText('1 of the 3 review days');
  await expect(box).toBeVisible();

  // One more on this text comes next, and the learner keeps the text.
  await tabTo(
    page,
    page.getByRole('button', { name: 'Another question on this passage' }),
    'Shift+Tab',
  );
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(second.question);
  await expect(heading).toBeFocused();
  await expect(box.locator('p')).toHaveText([...longPassage]);
});

test('scrolls the question by itself, also with the keyboard after the answer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  const api = await openWorkspace(page);
  const [blank41, blank42, first] = readingQuestionsOf(api);
  await startReading(page);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('Blank 41');
  await answerByKey(page, blank41);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('Blank 42');
  await answerByKey(page, blank42);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(first.question);
  await answerByKey(page, first, wrongChoiceForQuestion(first));

  const column = page.locator('app-practice-question');
  await expect.poll(() => scrollTop(column)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(560);
  await expect(page.getByRole('button', { name: 'Next question' })).toBeInViewport({
    ratio: 1,
  });
  await expect(passageOf(page)).toBeInViewport({ ratio: 1 });

  // No choice can be reached any more: the column itself takes the keys.
  await tabTo(page, column, 'Shift+Tab');
  await page.keyboard.press('End');
  await expect(column.getByText(first.rationale)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Home');
  await expect.poll(() => scrollTop(column)).toBe(0);
});

test('has the passage above the question in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 800 });
  const api = await openWorkspace(page);
  const [blank41, blank42, first] = readingQuestionsOf(api);
  await startReading(page);
  const heading = page.getByRole('heading', { level: 1 });
  const box = passageOf(page);
  for (const [question, name] of [
    [blank41, 'Blank 41'],
    [blank42, 'Blank 42'],
  ] as const) {
    await expect(heading).toHaveText(name);
    await page.getByRole('radio', { name: question.answer }).check();
    await page.getByRole('button', { name: 'Submit answer' }).click();
    await page.getByRole('button', { name: 'Next question' }).click();
  }

  await expect(heading).toHaveText(first.question);
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(box).toBeInViewport({ ratio: 1 });
  const text = await box.boundingBox();
  expect(text?.height ?? 0).toBeLessThanOrEqual(400);
  expect((text?.y ?? 0) + (text?.height ?? 0)).toBeLessThan(
    (await heading.boundingBox())?.y ?? 0,
  );
  expect(await scrollTop(box)).toBe(0);
  await box.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => scrollTop(box)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(720);

  // After the answer the text is still there to look for the proof.
  await page.getByRole('radio', { name: wrongChoiceForQuestion(first) }).check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await expect(page.getByRole('status')).toHaveText('Not correct');
  await box.scrollIntoViewIfNeeded();
  await expect(box).toBeInViewport({ ratio: 1 });
});

test('reads a passage in Traditional Chinese, and finds the blank among the mistakes', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, { readingQuestions: true });
  await seedMockApiConfig(page, apiBaseUrl, devToken, 'zh-Hant');
  await page.goto('/');
  await page.getByLabel('名稱').fill(api.project.name);
  await page.getByLabel('說明').fill(api.project.description);
  await page.getByRole('button', { name: '建立專案' }).click();
  await page.getByRole('link', { name: '教材', exact: true }).click();
  await page.getByLabel('教材檔案', { exact: true }).setInputFiles({
    name: readingSourceOf(api).filename,
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% mocked text pdf\n'),
  });
  await page.getByRole('button', { name: '上傳檔案' }).click();
  await expect(page.getByRole('heading', { name: '可以查看了' })).toBeVisible();
  await page.getByRole('link', { name: '練習', exact: true }).click();
  await page.getByRole('radio', { name: '一份教材' }).check();
  await page
    .getByRole('combobox', { name: '教材', exact: true })
    .selectOption('source-reading');
  await page.getByRole('button', { name: '開始練習' }).click();

  const heading = page.getByRole('heading', { level: 1 });
  const box = passageOf(page, '文章');
  await expect(heading).toHaveText('空格 41');
  await expect(heading).toHaveAccessibleDescription(
    '第 1 題，共 6 題 這一題要看文章作答。',
  );
  await expect(box.locator('p')).toHaveText([...clozePassage]);
  const [blank41, ...others] = readingQuestionsOf(api);
  await page.getByRole('radio', { name: wrongChoiceForQuestion(blank41) }).check();
  await page.getByRole('button', { name: '送出答案' }).click();
  await expect(
    page.getByRole('button', { name: '第 1 題，空格 41，答錯了' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '下一題' }).click();
  const withoutPassage = others[others.length - 1];
  for (const question of others.slice(0, -1)) {
    await page.getByRole('radio', { name: question.answer }).check();
    await page.getByRole('button', { name: '送出答案' }).click();
    await page.getByRole('button', { name: '下一題' }).click();
  }
  await expect(heading).toHaveText(withoutPassage.question);
  const missing = page.locator('app-passage');
  await expect(missing).toContainText('這一題的文章沒有讀到，請對照原始檔。');
  await expect(missing).toContainText('jlpt-n1-passages.pdf，第 4 頁');
  await page.getByRole('radio', { name: withoutPassage.answer }).check();
  await page.getByRole('button', { name: '送出答案' }).click();
  await page.getByRole('button', { name: '看結果' }).click();

  await page.getByRole('link', { name: '看錯題' }).click();
  await expect(chosenMistake(page)).toHaveText('空格 41');
  await expect(page.getByRole('radio', { name: /^空格 41/ })).toBeChecked();
  await page.getByRole('button', { name: '顯示文章' }).click();
  await expect(box.locator('p')).toHaveText([...clozePassage]);
  await page.getByRole('button', { name: '收起文章' }).click();
  await expect(box).toBeHidden();
  expect(api.answerLooks()).toEqual([]);
});
