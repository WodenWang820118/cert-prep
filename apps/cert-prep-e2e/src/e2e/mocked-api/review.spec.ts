// The review of a mistake over several days against the mocked API, from the
// wrong answer until the question leaves the list: once with the keyboard
// alone, once in Chinese. The clock is the one of the mocked service.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerSheet, openPractice } from '../support/app-shell';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
  type CompleteQuestion,
  type MockCertPrepApi,
} from '../support/mock-api';
import {
  createWorkspaceWithUploadedSource,
  seedMockApiConfig,
  startRandomDraw,
  wrongChoiceForQuestion,
} from '../support/practice-flow';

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

function removedChoice(page: Page): Locator {
  return page.locator('app-choice-list label.is-removed');
}

/** The one choice that is struck out: not the right one, nor the last mistake. */
async function expectOneRemoved(
  page: Page,
  question: CompleteQuestion,
): Promise<string> {
  await expect(removedChoice(page)).toHaveCount(1);
  await expect(removedChoice(page).getByRole('radio')).toBeDisabled();
  const text = await removedChoice(page).locator('.choice-text').innerText();
  expect(question.choices).toContain(text);
  expect([question.answer, wrongChoiceForQuestion(question)]).not.toContain(text);
  return text;
}

/** The learner comes back to the window on another day, and the page knows it. */
async function comeBackTo(page: Page, heading: string): Promise<void> {
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading, {
      timeout: 500,
    });
  }).toPass({ timeout: 10_000 });
}

async function missFirstQuestion(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  await openPractice(page);
  await startRandomDraw(page, api, 1);
  await page
    .getByRole('radio', { name: wrongChoiceForQuestion(api.question) })
    .check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await page.getByRole('button', { name: 'See the result' }).click();
  // The result takes the focus; what is focused before that would lose it.
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
}

test('reviews a mistake with the keyboard alone until it leaves the list', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, { secondOnFirstPage: true });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  const { question } = api;
  await missFirstQuestion(page, api);

  const heading = page.getByRole('heading', { level: 1 });
  const status = page.locator('app-answer-explanation [role="status"]').first();
  const seeResult = page.getByRole('button', { name: 'See the result' });
  /** From the result or the list to the question, on another day. */
  async function startReview(days: number, due: string): Promise<void> {
    api.passDays(days);
    await page
      .getByRole('navigation', { name: 'Main pages' })
      .getByRole('link', { name: 'Mistakes' })
      .focus();
    await page.keyboard.press('Enter');
    await comeBackTo(page, '1 to review today');
    await expect(page.locator('[aria-current="step"]')).toContainText(due);
    await tabTo(page, page.getByRole('button', { name: 'Start review' }));
    await page.keyboard.press('Enter');
    await expect(heading).toHaveText(question.question);
    await expect(heading).toBeFocused();
  }
  async function answer(choice: string): Promise<void> {
    await page.keyboard.press(keyOf(question, choice));
    await page.keyboard.press('Enter');
    await expect(seeResult).toBeFocused();
  }

  // The first day: with a choice less, so it does not count.
  await startReview(1, 'Due since Jun 10, ready today');
  const remove = page.getByRole('button', { name: 'Remove one wrong choice' });
  await tabTo(page, remove);
  await expect(remove).toHaveAccessibleDescription(
    'A right answer then does not count as one of the three review days.',
  );
  await page.keyboard.press('Enter');
  const removed = await expectOneRemoved(page, question);
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole('radio').first()).toBeFocused();
  await page.keyboard.press(keyOf(question, removed));
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  // The arrows pass over it as well.
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('ArrowDown');
    await expect(removedChoice(page).getByRole('radio')).not.toBeChecked();
  }
  await answer(question.answer);
  await expect(status).toContainText(
    'A choice was removed, so this answer does not count.',
  );
  await expect(status).toContainText('Next review: Jun 11.');
  expect(api.attempts().at(-1)).toMatchObject({
    is_correct: true,
    choice_removed: true,
  });
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('1 of 1 correct');
  await expect(heading).toBeFocused();
  await expect(page.locator('app-review-result li')).toContainText(
    'Next review: Jun 11.',
  );
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Back to Mistakes' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/mistakes$/);

  // The next day with every choice: it counts. One more follows.
  await startReview(1, 'Due since Jun 11, ready today');
  await answer(question.answer);
  await expect(status).toContainText(
    'This answer counts: 1 of the 3 review days is done.',
  );
  await expect(status).toContainText('Next review: Jun 14.');
  await expect(page.locator('app-answer-comparison')).toContainText(
    wrongChoiceForQuestion(question),
  );
  await tabTo(
    page,
    page.getByRole('button', { name: 'One more from the same page' }),
    'Shift+Tab',
  );
  await page.keyboard.press('Enter');
  const [, more] = api.playableQuestions;
  await expect(heading).toHaveText(more.question);
  await expect(heading).toBeFocused();
  await expect(page.getByText('Question 2 of 2')).toBeVisible();
  await expect(answerSheet(page).getByRole('button')).toHaveCount(2);
  await expect(remove).toHaveCount(0);
  await page.keyboard.press(keyOf(more, more.answer));
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Correct');
  await expect(
    page.getByRole('button', { name: 'One more from the same page' }),
  ).toHaveCount(0);
  await expect(seeResult).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('app-review-result li')).toHaveText([
    /1 of the 3 review days is done\. Next review: Jun 14\.$/,
    /This question is not one of your mistakes\.$/,
  ]);

  // Wrong on the second day: the three days start over.
  await startReview(3, 'Due since Jun 14, ready today');
  await answer(wrongChoiceForQuestion(question));
  await expect(status).toContainText('The three review days start over.');
  await expect(status).toContainText('Next review: Jun 15.');
  await expect(page.locator('app-answer-comparison')).toHaveCount(0);
  await page.keyboard.press('Enter');

  for (const [days, due, said] of [
    [1, 'Jun 15', '1 of the 3 review days is done. Next review: Jun 18.'],
    [3, 'Jun 18', '2 of the 3 review days are done. Next review: Jun 25.'],
    [7, 'Jun 25', 'The question has left your mistakes.'],
  ] as const) {
    await startReview(days, `Due since ${due}, ready today`);
    await answer(question.answer);
    await page.keyboard.press('Enter');
    await expect(page.locator('app-review-result li')).toContainText(said);
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('There are no mistakes.')).toBeVisible();
  expect(api.wrongAnswers()).toHaveLength(0);
});

test('keeps a choice removed when the learner leaves, and also the app', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  const { question } = api;
  await missFirstQuestion(page, api);
  api.passDays(1);
  const pages = page.getByRole('navigation', { name: 'Main pages' });
  await pages.getByRole('link', { name: 'Mistakes' }).click();
  await page.getByRole('button', { name: 'Start review' }).click();
  await page.getByRole('button', { name: 'Remove one wrong choice' }).click();
  const removed = await expectOneRemoved(page, question);
  // Nor by mouse.
  const place = await removedChoice(page).boundingBox();
  await page.mouse.click((place?.x ?? 0) + 24, (place?.y ?? 0) + 24);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

  await pages.getByRole('link', { name: 'Sources' }).click();
  await pages.getByRole('link', { name: 'Practice' }).click();
  expect(await expectOneRemoved(page, question)).toBe(removed);

  await page.reload();
  await page.getByRole('button', { name: 'Continue practice' }).click();
  expect(await expectOneRemoved(page, question)).toBe(removed);
  await expect(page.getByText('One wrong choice is removed.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Remove one wrong choice' }),
  ).toHaveCount(0);
  await page.getByRole('radio', { name: question.answer }).check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await expect(
    page.getByText('A choice was removed, so this answer does not count.'),
  ).toBeVisible();
  expect(api.attempts().at(-1)).toMatchObject({ choice_removed: true });
});

test('reviews a mistake in Chinese until it leaves the list', async ({ page }) => {
  const api = await installMockCertPrepApi(page, { secondOnFirstPage: true });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  const { question } = api;
  await missFirstQuestion(page, api);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page
    .getByRole('combobox', { name: '語言 / Language' })
    .selectOption('zh-Hant');

  const heading = page.getByRole('heading', { level: 1 });
  const status = page.locator('app-answer-explanation [role="status"]').first();
  const rows = page.locator('app-review-result li');
  async function startReview(days: number): Promise<void> {
    api.passDays(days);
    await page.getByRole('link', { name: /^錯題 1$/ }).click();
    await comeBackTo(page, '今天要複習 1 題');
    await page.getByRole('button', { name: '開始複習' }).click();
    await expect(heading).toHaveText(question.question);
  }
  async function answer(choice: string): Promise<void> {
    await page.getByRole('radio', { name: choice }).check();
    await page.getByRole('button', { name: '送出答案' }).click();
  }
  async function finish(outcome: string): Promise<void> {
    await page.getByRole('button', { name: '看結果' }).click();
    await expect(rows.first()).toContainText(outcome);
    await page.getByRole('link', { name: '回到錯題' }).click();
    await expect(page).toHaveTitle('錯題 - Cert Prep');
  }

  await startReview(1);
  await expect(page.getByText('刪去後，這次答對不計入三個複習日。')).toBeVisible();
  await page.getByRole('button', { name: '刪去一個錯誤選項' }).click();
  await expectOneRemoved(page, question);
  await expect(removedChoice(page)).toContainText('已刪去');
  await expect(page.getByText('已刪去一個錯誤選項')).toBeVisible();
  await answer(question.answer);
  await expect(status).toContainText('刪去過選項，這次答對不計入。');
  await expect(status).toContainText('下次複習日是 6月11日。');
  const compared = page.locator('app-answer-comparison');
  await expect(compared.getByText('上次選錯的答案')).toBeVisible();
  await expect(compared.getByText(wrongChoiceForQuestion(question))).toBeVisible();
  await page.getByRole('button', { name: '請 AI 解說' }).click();
  await expect.poll(() => api.wrongAnswerExplanations().length).toBe(1);
  await expect(
    page.getByText(api.wrongAnswerExplanations()[0].why_correct),
  ).toBeVisible();
  await finish('下次複習日是 6月11日。');

  // The same day with every choice: the grade has shown the answer.
  await expect(heading).toHaveText('今天不用複習，下次是 6月11日');
  await page.getByRole('button', { name: '只複習這一題' }).click();
  await answer(question.answer);
  await expect(status).toContainText('今天看過答案，這次答對不計入。');
  await finish('下次複習日是 6月11日。');

  await startReview(1);
  await answer(question.answer);
  await expect(status).toContainText('三個複習日已完成 1 個。');
  await expect(status).toContainText('下次複習日是 6月14日。');
  await page.getByRole('button', { name: '再練同一頁的一題' }).click();
  const [, more] = api.playableQuestions;
  await expect(heading).toHaveText(more.question);
  await expect(page.getByText('第 2 題，共 2 題')).toBeVisible();
  await answer(more.answer);
  await expect(status).toHaveText('答對了');
  await page.getByRole('button', { name: '看結果' }).click();
  await expect(rows.nth(1)).toContainText('這一題不在錯題裡。');
  await page.getByRole('link', { name: '回到錯題' }).click();
  await expect(heading).toHaveText('今天不用複習，下次是 6月14日');

  await startReview(3);
  await answer(wrongChoiceForQuestion(question));
  await expect(status).toContainText('三個複習日重新開始。');
  await expect(status).toContainText('下次複習日是 6月15日。');
  await finish('下次複習日是 6月15日。');

  // Too early: it can be practised alone and does not count.
  await page.getByRole('button', { name: '只複習這一題' }).click();
  await answer(question.answer);
  await expect(status).toContainText('還沒到複習日，這次答對不計入。');
  await finish('下次複習日是 6月15日。');

  await startReview(1);
  await answer(question.answer);
  await finish('下次複習日是 6月18日。');
  await startReview(3);
  await answer(question.answer);
  await finish('下次複習日是 6月25日。');
  await startReview(7);
  await answer(question.answer);
  await expect(status).toContainText(
    '三個複習日都完成了，這一題已從錯題移除。',
  );
  // The AI explains it also after the last answer cleared it.
  await page.getByRole('button', { name: '請 AI 解說' }).click();
  await expect.poll(() => api.wrongAnswerExplanations().length).toBe(2);
  await expect(page.getByText('下次遇到時：')).toBeVisible();
  await finish('這一題已從錯題移除。');
  await expect(page.getByText('目前沒有錯題')).toBeVisible();
});

test('ends a review of several days with what is due by then', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page
    .getByRole('combobox', { name: '語言 / Language' })
    .selectOption('zh-Hant');
  const heading = page.getByRole('heading', { level: 1 });
  const alert = page.getByRole('alert');
  const status = page.locator('app-answer-explanation [role="status"]').first();
  const next = page.getByRole('button', { name: '下一題' });
  const seeResult = page.getByRole('button', { name: '看結果' });
  /** The question at this place, whichever of the two it is. */
  async function answer(
    number: number,
    choiceOf: (asked: CompleteQuestion) => string,
  ): Promise<void> {
    await expect(page.getByText(`第 ${number} 題，共 2 題`)).toBeVisible();
    const shown = await heading.innerText();
    const asked = api.playableQuestions.find(({ question }) => question === shown);
    if (asked === undefined) throw new Error(`Unexpected question: ${shown}`);
    await page.getByRole('radio', { name: choiceOf(asked) }).check();
    await page.getByRole('button', { name: '送出答案' }).click();
  }

  await page.getByRole('link', { name: '練習', exact: true }).click();
  await page.getByRole('spinbutton', { name: '題數' }).fill('2');
  await page.getByRole('button', { name: '開始練習' }).click();
  await answer(1, wrongChoiceForQuestion);
  await next.click();
  await answer(2, wrongChoiceForQuestion);
  await seeResult.click();

  api.passDays(1);
  await page.getByRole('link', { name: /^錯題 2$/ }).click();
  await comeBackTo(page, '今天要複習 2 題');
  await page.getByRole('button', { name: '開始複習' }).click();
  await answer(1, (asked) => asked.answer);
  await expect(status).toContainText('下次複習日是 6月13日。');

  // The AI fails: said once, beside its button, and not at the next question.
  await page.route(/\/explanation$/, (route) => route.abort());
  await page.getByRole('button', { name: '請 AI 解說' }).click();
  await expect(page.locator('app-ai-explanation').getByRole('alert')).toBeVisible();
  await expect(alert).toHaveCount(1);
  await next.click();
  await expect(page.getByText('第 2 題，共 2 題')).toBeVisible();
  await expect(alert).toHaveCount(0);

  api.passDays(4);
  await answer(2, (asked) => asked.answer);
  await expect(status).toContainText('下次複習日是 6月17日。');
  await seeResult.click();
  await expect(page.locator('app-review-result li')).toHaveText([
    /已完成 1 個。這一題仍待複習（6月13日到期）。$/,
    /已完成 1 個。下次複習日是 6月17日。$/,
  ]);
});
