// The practice page against the mocked API: with the keyboard alone, its answer
// sheet, and what stays when the learner leaves it.
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  answerSheet,
  openMistakes,
  openPractice,
  openSources,
  selectProject,
} from '../support/app-shell';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
  type CompleteQuestion,
} from '../support/mock-api';
import {
  chosenMistake,
  comeBackAfterDays,
  completePracticeQuestions,
  createWorkspaceWithUploadedSource,
  seedMockApiConfig,
  startRandomDraw,
  wrongChoiceForQuestion,
} from '../support/practice-flow';

async function openWorkspace(page: Page) {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  return api;
}

async function tabTo(page: Page, target: Locator, key = 'Tab'): Promise<void> {
  for (let step = 0; step < 12; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

/** The key that chooses an answer: its place among the choices. */
function keyOf(question: CompleteQuestion, answer: string): string {
  return String(question.choices.indexOf(answer) + 1);
}

test('goes from the start to the mistakes with the keyboard alone', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const [first, second] = api.playableQuestions;
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('link', { name: 'Practice' })
    .focus();
  await page.keyboard.press('Enter');
  const scope = page.getByRole('radio', { name: 'All questions' });
  await expect(scope).toBeEnabled();

  const reach = (target: Locator) => tabTo(page, target);
  await reach(scope);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'One source' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(scope).toBeChecked();
  const size = page.getByRole('spinbutton', { name: 'Number of questions' });
  await reach(size);
  const thisTime = page.getByText(/this time/);
  await expect(thisTime).toHaveText(
    `${api.playableQuestions.length} questions this time`,
  );
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await expect(thisTime).toHaveCount(0);
  await page.keyboard.type('01');
  await expect(thisTime).toHaveText('1 question this time');
  await expect(size).toHaveValue('01');
  await page.keyboard.type('0');
  await expect(thisTime).toHaveCount(0);
  await expect(size).toHaveValue('010');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('2');
  await expect(thisTime).toHaveText('2 questions this time');
  await expect(size).toBeFocused();
  await page.keyboard.press('Enter');

  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(first.question);
  await expect(heading).toBeFocused();
  await page.keyboard.press(keyOf(first, wrongChoiceForQuestion(first)));
  await expect(
    page.getByRole('radio', { name: wrongChoiceForQuestion(first) }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Not correct');
  await expect(page.getByRole('button', { name: 'Next question' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(heading).toHaveText(second.question);
  await expect(heading).toBeFocused();
  await page.keyboard.press(keyOf(second, second.answer));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Correct');
  const seeResult = page.getByRole('button', { name: 'See the result' });
  await expect(seeResult).toBeFocused();

  // Enter on the folded explanation opens it and does not go on.
  const fold = page.getByRole('button', { name: 'Explanation written by AI' });
  await tabTo(page, fold, 'Shift+Tab');
  await expect(page.getByText(second.rationale)).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText(second.rationale)).toBeVisible();
  await page.keyboard.press('1');
  await expect(fold).toBeFocused();
  await expect(heading).toHaveText(second.question);
  await page.keyboard.press('Space');
  await expect(page.getByText(second.rationale)).toBeHidden();
  await reach(seeResult);
  await page.keyboard.press('Enter');

  await expect(heading).toHaveText('1 of 2 correct');
  await expect(heading).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'See mistakes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/mistakes$/);
  await expect(heading).toHaveText('Nothing to review until Jun 10');
  await expect(chosenMistake(page)).toHaveText(first.question);

  // Not due yet: it can be practised, and the answer is a key away.
  const show = page.getByRole('button', { name: 'Show the answer' });
  await reach(show);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('radio', { name: `${first.answer} Correct answer` }),
  ).toBeVisible();
  const single = page.getByRole('button', { name: 'Review only this one' });
  await tabTo(page, single, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(first.question);
  await expect(heading).toBeFocused();
});

test('chooses among the mistakes with the keyboard, and reviews what is due', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const questions = api.playableQuestions.slice(0, 2);
  await startRandomDraw(page, api, 2);
  await completePracticeQuestions(page, api, questions, wrongChoiceForQuestion);
  api.passDays(1);
  await openMistakes(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '2 to review today',
  );
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('link', { name: 'Settings' })
    .focus();

  const start = page.getByRole('button', { name: 'Start review' });
  await page.keyboard.press('Tab');
  await expect(start).toBeFocused();
  // The whole list is one stop; the arrows choose, and Tab goes to the question.
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('radio', { name: questions[0].question }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(chosenMistake(page)).toHaveText(questions[1].question);
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Review only this one' }),
  ).toBeFocused();

  await tabTo(page, start, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Question 1 of 2')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

for (const width of [1280, 720]) {
  test(`keeps the chosen mistake in view beside a hundred, ${width} px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const api = await openWorkspace(page);
    const passage =
      '次の文章を読んで、後の問いに対する答えとして最もよいものを、１・２・３・４から一つ選びなさい。'.repeat(8);
    const mistakes = Array.from({ length: 100 }, (_, index) => ({
      attempt_id: `attempt-${index + 1}`,
      session_id: 'session-long',
      question_id: `question-${index + 1}`,
      question: `問${index + 1}。${passage}`,
      selected_answer: '一概に',
      correct_answer: '念入りに',
      rationale: null,
      rationale_origin: null,
      citation_page: Math.floor(index / 3) + 1,
      source_excerpt: passage,
      source_id: api.source.id,
      created_at: '2026-06-09T00:00:00Z',
      answer_key_source: 'manual',
      miss_count: 1,
      review_days_done: 0,
      next_review_on: '2026-06-10',
      is_due: index === 59,
    }));
    await page.route(/\/wrong-answers$/, (route) =>
      route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: { items: mistakes },
      }),
    );
    await page.reload();
    await openMistakes(page);

    const radio = (number: number) =>
      page.getByRole('radio', { name: `問${number}。` });
    await expect(chosenMistake(page)).toHaveText(mistakes[59].question);
    await expect(radio(60)).toBeInViewport({ ratio: 1 });

    for (const number of [100, 1]) {
      await radio(number).check();
      await expect(chosenMistake(page)).toHaveText(mistakes[number - 1].question);
      await expect(chosenMistake(page)).toBeInViewport();
      await expect(radio(number)).toBeInViewport();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
  });
}

test('shows an answered question again and keeps the place of the open one', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const questions = api.playableQuestions.slice(0, 3);
  await startRandomDraw(page, api);
  const heading = page.getByRole('heading', { level: 1 });
  const sheet = answerSheet(page).getByRole('button');
  await expect(sheet.nth(1)).toBeDisabled();
  for (const question of questions.slice(0, 2)) {
    await page.getByRole('radio', { name: question.answer }).check();
    await page.getByRole('button', { name: 'Submit answer' }).click();
    await page.getByRole('button', { name: 'Next question' }).click();
  }
  await expect(heading).toHaveText(questions[2].question);
  await page.getByRole('radio', { name: questions[2].answer }).check();

  await sheet.nth(0).click();
  await expect(heading).toHaveText(questions[0].question);
  await expect(page.getByText('Your answer, correct')).toBeVisible();
  await page.getByRole('button', { name: 'Back to question 3' }).click();
  await expect(
    page.getByRole('radio', { name: questions[2].answer }),
  ).toBeChecked();

  // Another page and back: the same question, with the chosen answer.
  await openSources(page);
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('link', { name: 'Practice' })
    .click();
  await expect(heading).toHaveText(questions[2].question);
  await expect(
    page.getByRole('radio', { name: questions[2].answer }),
  ).toBeChecked();
});

test('continues an unfinished practice where it stopped, or gives it up', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const [first, second] = api.playableQuestions;
  const total = api.playableQuestions.length;
  await startRandomDraw(page, api);
  await page.getByRole('radio', { name: first.answer }).check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await expect(page.getByRole('status')).toHaveText('Correct');

  await page.reload();
  await expect(
    page.getByRole('heading', { name: `You stopped at question 2 of ${total}` }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  await page.getByRole('button', { name: 'Continue practice' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(second.question);

  await page.reload();
  await page.getByRole('button', { name: 'Abandon', exact: true }).click();
  await page.getByRole('button', { name: 'Abandon practice' }).click();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeEnabled();
  await expect(page.getByText('You stopped at')).toBeHidden();
});

test('gives up a running practice with the keyboard and keeps its answers', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  const [first, second] = api.playableQuestions;
  await startRandomDraw(page, api);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(first.question);
  await page.keyboard.press(keyOf(first, wrongChoiceForQuestion(first)));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Next question' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText(second.question);
  await expect(heading).toBeFocused();

  const abandon = page.getByRole('button', { name: 'Abandon', exact: true });
  const keep = page.getByRole('button', { name: 'Keep it' });
  const confirm = page.getByRole('button', { name: 'Abandon practice' });
  await page.keyboard.press('Shift+Tab');
  await expect(abandon).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText(
    'You cannot continue it afterwards. The answers you gave are kept.',
  );
  await expect(keep).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(abandon).toBeFocused();
  await expect(heading).toHaveText(second.question);

  // A request that fails leaves the practice and the focus where they were.
  await page.route(/\/abandon$/, (route) => route.abort(), { times: 1 });
  await page.keyboard.press('Enter');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(2);
  await expect(confirm).toBeFocused();
  await expect(heading).toHaveText(second.question);

  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('What will you practise today?');
  await expect(page.getByRole('radio', { name: 'All questions' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeEnabled();
  expect(api.currentSession()?.status).toBe('abandoned');
  expect(api.attempts()).toMatchObject([
    { question_id: first.id, is_correct: false },
  ]);
  await openMistakes(page);
  await expect(chosenMistake(page)).toHaveText(first.question);
});

test('practises the mistakes due today, and says why while there are none', async ({
  page,
}) => {
  const api = await openWorkspace(page);
  await openPractice(page);
  const mistakes = page.getByRole('radio', { name: 'Mistakes due today' });
  await expect(mistakes).toBeDisabled();
  await expect(mistakes).toHaveAccessibleDescription(
    'There are no mistakes to practise.',
  );

  await startRandomDraw(page, api, 1);
  await page.getByRole('radio', { name: wrongChoiceForQuestion(api.question) }).check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await page.getByRole('button', { name: 'See the result' }).click();
  await page.getByRole('button', { name: 'Practise again' }).click();
  await expect(mistakes).toBeDisabled();
  await expect(mistakes).toHaveAccessibleDescription('No mistakes are due today.');

  // On the next day the page that was left open offers them.
  await comeBackAfterDays(page, api, 1);
  await mistakes.check();
  await expect(
    page.getByRole('button', { name: 'Start practice' }),
  ).toHaveAccessibleDescription('1 question this time');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(answerSheet(page)).toBeVisible();
  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'review_retry',
    question_count: 1,
  });

  await openMistakes(page);
  await selectProject(page, api.project);
  await openPractice(page);
  await expect(page.getByText('You stopped at question 1 of 1')).toBeVisible();
});

test('keeps the question on screen in view on a sheet of a hundred', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.route(/\/practice-sessions(\/[^/]+)?$/, async (route) => {
    if (route.request().method() === 'GET' && route.request().url().endsWith('practice-sessions')) {
      return route.fallback();
    }
    const questions = Array.from({ length: 100 }, (_, index) => ({
      id: `long-${index + 1}`,
      question: `Long question ${index + 1}`,
      choices: ['A', 'B', 'C', 'D'],
      answer: 'A',
      rationale: 'Because.',
      citation_page: 1,
      source_excerpt: null,
      source_id: null,
      answer_key_source: null,
    }));
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        id: 'session-long',
        project_id: /projects\/([^/]+)/.exec(route.request().url())?.[1],
        question_ids: questions.map((question) => question.id),
        questions,
        mode: 'random_draw',
        source_id: null,
        question_count: 100,
        random_seed: 1,
        status: 'active',
        created_at: '2026-06-17T00:00:00Z',
        completed_at: null,
        abandoned_at: null,
        attempts: questions.slice(0, 60).map((question) => ({
          id: `attempt-${question.id}`,
          session_id: 'session-long',
          project_id: 'project',
          question_id: question.id,
          selected_answer: 'B',
          is_correct: false,
          created_at: '2026-06-17T00:01:00Z',
        })),
      },
    });
  });
  await openPractice(page);
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Long question 61');
  const current = answerSheet(page).locator('[aria-current="true"]');
  await expect(current).toHaveText('61');
  await expect(current).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
});
