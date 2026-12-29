import { expect, type Locator, type Page } from '@playwright/test';
import type { SourceRead, ProjectRead } from '@cert-prep/api';
import type {
  CompleteQuestion,
  CompleteQuestionWithExcerpt,
  MockCertPrepApi,
} from './mock-api';
import {
  answerSheet,
  createProject,
  openMistakes,
  openPractice,
  openSources,
  selectProject,
} from './app-shell';

export async function seedMockApiConfig(
  page: Page,
  baseUrl: string,
  token: string,
  language: 'en' | 'zh-Hant' = 'en',
): Promise<void> {
  await page.addInitScript(
    ([apiBaseUrl, devToken, savedLanguage]) => {
      localStorage.setItem('certPrepApiBaseUrl', apiBaseUrl);
      localStorage.setItem('certPrepApiToken', devToken);
      localStorage.setItem('certPrepLanguage', savedLanguage);
    },
    [baseUrl, token, language],
  );
}

export async function uploadSourceAndExpectQuestion(
  page: Page,
  api: MockCertPrepApi,
  options: {
    readonly source?: SourceRead;
    readonly question?: CompleteQuestionWithExcerpt;
  } = {},
): Promise<void> {
  const source = options.source ?? api.source;
  const question = options.question ?? api.question;

  const sourceFileInput = page.locator('input[aria-label="Source files"]');
  await sourceFileInput.setInputFiles([]);
  await sourceFileInput.setInputFiles({
    name: source.filename,
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% mocked text pdf\n'),
  });
  await page.getByRole('button', { name: 'Upload files' }).click();
  await expect(
    page
      .locator('.workbench-file-name')
      .getByText(source.filename, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Ready to review' }),
  ).toBeVisible();
  await expect(page.getByText(question.question)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText(question.source_excerpt)).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page
      .getByTestId('question-card')
      .filter({ hasText: question.question }),
  ).toBeVisible();
}

export async function createWorkspaceWithUploadedSource(
  page: Page,
  api: MockCertPrepApi,
  options: {
    readonly project?: ProjectRead;
    readonly source?: SourceRead;
    readonly question?: CompleteQuestionWithExcerpt;
  } = {},
): Promise<void> {
  const project = options.project ?? api.project;
  await page.goto('/');
  await createProject(page, project);
  await openSources(page);
  await uploadSourceAndExpectQuestion(page, api, options);
}

export async function startRandomDraw(
  page: Page,
  api: MockCertPrepApi,
  questionCount = api.playableQuestions.length,
): Promise<void> {
  await openPractice(page);
  await expectRandomDrawAvailableCount(page, api.playableQuestions.length);
  await page.getByRole('radio', { name: 'All questions' }).check();
  await page
    .getByRole('spinbutton', { name: 'Number of questions' })
    .fill(String(questionCount));
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expectCurrentSessionVisible(page, api);
}

export async function startWholeSource(
  page: Page,
  api: MockCertPrepApi,
  source = api.wholeSource,
): Promise<void> {
  await expectWholeSourceOptions(page, api);
  await page
    .getByRole('combobox', { name: 'Source', exact: true })
    .selectOption(source.id);
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expectCurrentSessionVisible(page, api);
}

export async function selectActiveSource(
  page: Page,
  source: SourceRead,
): Promise<void> {
  await openSources(page);
  await page.getByLabel('Project source library').selectOption(source.id);
  await expect(
    page
      .locator('.workbench-file-name')
      .getByText(source.filename, { exact: true }),
  ).toBeVisible();
}

export async function runMultiPdfIsolationScenario(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  await createWorkspaceWithUploadedSource(page, api);
  await selectProject(page, api.project);
  const alternateSource = api.sources[1];
  const defaultSource = api.sources[0];
  if (alternateSource === undefined || defaultSource === undefined) {
    throw new Error('Multi-PDF isolation requires two mocked sources.');
  }

  for (const source of [alternateSource, defaultSource]) {
    const selectedSourceQuestions = api.playableQuestionsForSource(source.id);
    await selectActiveSource(page, source);
    await startWholeSource(page, api, source);
    expectWholeSourceSessionToUseOnlySource(api, source);
    await completePracticeQuestions(
      page,
      api,
      selectedSourceQuestions,
      (question) => question.answer,
    );
    expect(api.wrongAnswers()).toHaveLength(0);
  }
}

export async function runMultiPdfBatchUploadScenario(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const [firstSource, secondSource] = api.sources;
  if (firstSource === undefined || secondSource === undefined) {
    throw new Error('Multi-PDF batch upload requires two mocked sources.');
  }

  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);

  const requestMarker = api.markRequestLog();
  await page.locator('input[aria-label="Source files"]').setInputFiles(
    [firstSource, secondSource].map((source) => ({
      name: source.filename,
      mimeType: 'application/pdf',
      buffer: Buffer.from(`%PDF-1.4\n% mocked ${source.id} pdf\n`),
    })),
  );
  await page.getByRole('button', { name: 'Upload files' }).click();

  await expectSourceLibraryOption(page, firstSource);
  await expectSourceLibraryOption(page, secondSource);
  expect(
    api
      .requestLogSince(requestMarker)
      .filter(
        (path) => path === `POST /projects/${api.project.id}/sources`,
      ),
  ).toHaveLength(2);

  for (const source of [firstSource, secondSource]) {
    await selectSourceFromLibrary(page, source);
    const [question] = api.playableQuestionsForSource(source.id);
    if (question === undefined) {
      throw new Error(`Source ${source.id} needs a playable mocked question.`);
    }
    await expectAiInferredPlayableQuestion(page, question);
  }

  await startWholeSource(page, api, secondSource);
  expectWholeSourceSessionToUseOnlySource(api, secondSource);
}

export function expectWholeSourceSessionToUseOnlySource(
  api: MockCertPrepApi,
  source: SourceRead,
): void {
  const selectedSourceQuestions = api.playableQuestionsForSource(source.id);
  const excludedQuestionIds = api.playableQuestions
    .filter((question) => question.source_id !== source.id)
    .map((question) => question.id);
  const session = api.currentSession();

  expect(session).not.toBeNull();
  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'full_source',
    source_id: source.id,
    question_count: selectedSourceQuestions.length,
  });
  expect(session?.question_ids).toEqual(
    selectedSourceQuestions.map((question) => question.id),
  );
  expect(session?.question_ids).toEqual(
    expect.not.arrayContaining(excludedQuestionIds),
  );
}

async function expectSourceLibraryOption(
  page: Page,
  source: SourceRead,
): Promise<void> {
  await expect(
    page
      .getByLabel('Project source library')
      .locator('option', { hasText: source.filename }),
  ).toHaveCount(1);
}

async function selectSourceFromLibrary(
  page: Page,
  source: SourceRead,
): Promise<void> {
  const sourceLibrary = page.getByLabel('Project source library');
  await sourceLibrary.selectOption(source.id);
  await expect(sourceLibrary).toHaveValue(source.id);
}

async function expectAiInferredPlayableQuestion(
  page: Page,
  question: CompleteQuestion,
): Promise<void> {
  // The panel lists only playable questions, so a listed card is playable; its answer
  // is marked as inferred both by the card header and by the answer.
  const card = page.getByTestId('question-card').filter({
    hasText: question.question,
  });
  await expect(card).toBeVisible();
  await expect(card.getByTestId('ai-inferred-answer')).toHaveText([
    'System-inferred answer',
    'System-inferred answer',
  ]);
}

function countOfQuestions(count: number): string {
  return `${count} ${count === 1 ? 'question' : 'questions'}`;
}

/** How many questions the practice page has in all. */
export async function expectRandomDrawAvailableCount(
  page: Page,
  count: number,
): Promise<void> {
  await expect(
    page.getByRole('radio', { name: 'All questions' }),
  ).toHaveAccessibleDescription(countOfQuestions(count));
}

export async function expectWholeSourceOptions(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  await openPractice(page);
  await page.getByRole('radio', { name: 'One source' }).check();
  const sourceSelect = page.getByRole('combobox', {
    name: 'Source',
    exact: true,
  });
  const selectedSourceQuestionCount = api.playableQuestionsForSource(
    api.wholeSource.id,
  ).length;
  await expect(
    sourceSelect.locator('option', {
      hasText: `${api.wholeSource.filename} (${countOfQuestions(selectedSourceQuestionCount)})`,
    }),
  ).toHaveCount(1);

  for (const source of api.sources) {
    const questionCount = api.playableQuestionsForSource(source.id).length;
    if (questionCount === 0) {
      await expect(
        sourceSelect.locator('option', { hasText: source.filename }),
      ).toHaveCount(0);
    }
  }
}

export async function completePracticeQuestions(
  page: Page,
  api: MockCertPrepApi,
  questions: readonly CompleteQuestion[],
  answerForQuestion: (question: CompleteQuestion) => string,
): Promise<void> {
  const initialAttemptCount = api.attempts().length;
  let right = 0;

  for (const [index, question] of questions.entries()) {
    const answer = answerForQuestion(question);
    const isRight = answer === question.answer;
    right += Number(isRight);
    await expect(
      page.getByRole('heading', { name: question.question, level: 1 }),
    ).toBeVisible();
    await page.getByRole('radio', { name: answer }).check();
    await page.getByRole('button', { name: 'Submit answer' }).click();

    // The same question stays, with its grade and its explanation.
    await expect(
      page.getByRole('status').getByRole('heading', { level: 2 }),
    ).toHaveText(isRight ? 'Correct' : 'Not correct');
    await expect(
      answerSheet(page).getByRole('button', {
        name: `Question ${index + 1}, ${isRight ? 'correct' : 'not correct'}`,
        exact: true,
      }),
    ).toHaveAttribute('aria-current', 'true');
    await expectRationale(page.locator('app-answer-explanation'), question);
    await page
      .getByRole('button', {
        name: index + 1 < questions.length ? 'Next question' : 'See the result',
      })
      .click();
  }

  await expect(
    page.getByRole('heading', {
      name: `${right} of ${questions.length} correct`,
      level: 1,
    }),
  ).toBeVisible();
  expect(api.attempts()).toHaveLength(initialAttemptCount + questions.length);
}

/** The explanation of a question; what the model wrote has to be opened. */
async function expectRationale(
  part: Locator,
  question: CompleteQuestion,
): Promise<void> {
  const text = part.getByText(question.rationale);
  const fold = part.getByRole('button', { name: 'Explanation written by AI' });
  if (question.rationale_origin === 'model') {
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(text).toBeHidden();
    await fold.click();
  } else {
    await expect(fold).toHaveCount(0);
  }
  await expect(text).toBeVisible();
}

/** The question whose review days and answer stand beside the list. */
export function chosenMistake(page: Page): Locator {
  return page.locator('app-mistake-detail').getByRole('heading', { level: 2 });
}

/** Practises one mistake until a right answer after 1, 3 and 7 days clears it. */
export async function reviewMistakeUntilItIsCleared(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const question = api.question;
  const wrongAnswer = api
    .wrongAnswers()
    .find((candidate) => candidate.question_id === question.id);
  expect(wrongAnswer).toBeDefined();

  // A right answer on the day of the mistake changes nothing.
  const visits = [
    { days: 0, head: 'Nothing to review until Jun 10', next: 'After 1 day Jun 10' },
    { days: 1, head: '1 to review today', next: 'After 1 day Due since Jun 10, ready today' },
    { days: 3, head: '1 to review today', next: 'After 3 days Due since Jun 13, ready today' },
    { days: 7, head: '1 to review today', next: 'After 7 days Due since Jun 20, ready today' },
  ];
  for (const { days, head, next } of visits) {
    api.passDays(days);
    await openMistakes(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(head);
    await expect(page.locator('[aria-current="step"]')).toHaveText(next, {
      useInnerText: true,
    });
    const start = page.getByRole('button', { name: 'Start review' });
    if (days === 0) {
      await expect(start).toHaveCount(0);
      await expect(page.getByText('it does not count yet')).toBeVisible();
      await page.getByRole('button', { name: 'Review only this one' }).click();
    } else {
      await start.click();
    }

    await expect(answerSheet(page)).toBeVisible();
    await expect
      .poll(() => api.practiceSessionPayload())
      .toMatchObject({
        mode: 'review_retry',
        wrong_attempt_ids: [wrongAnswer?.attempt_id],
        question_count: 1,
      });
    await completePracticeQuestions(
      page,
      api,
      [question],
      (question) => question.answer,
    );
  }
  expect(api.wrongAnswers()).toHaveLength(0);

  await openMistakes(page);
  await expect(page.getByText('There are no mistakes.')).toBeVisible();
}

/** Of two mistakes one is reviewed first, so that only the other one is due. */
export async function reviewWhatIsDueAlone(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const questions = api.playableQuestions.slice(0, 2);
  await completePracticeQuestions(page, api, questions, wrongChoiceForQuestion);
  const [reviewed, waiting] = api.wrongAnswers();
  api.passDays(1);

  await openMistakes(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '2 to review today',
  );
  await page.getByRole('radio', { name: reviewed.question }).check();
  await page.getByRole('button', { name: 'Review only this one' }).click();
  await completePracticeQuestions(
    page,
    api,
    questions.filter(({ id }) => id === reviewed.question_id),
    (question) => question.answer,
  );

  await openMistakes(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '1 to review today',
  );
  await expect(page.getByText('2 mistakes in all')).toBeVisible();
  await expect(chosenMistake(page)).toHaveText(waiting.question);
  await expect(
    page.getByRole('radio', { name: `${reviewed.question} Jun 13` }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Start review' }).click();
  await expect(answerSheet(page)).toBeVisible();
  await expect
    .poll(() => api.practiceSessionPayload())
    .toMatchObject({
      mode: 'review_retry',
      wrong_attempt_ids: [waiting.attempt_id],
      question_count: 1,
    });
}

/** The learner comes back to the open window, days later. */
export async function comeBackAfterDays(
  page: Page,
  api: MockCertPrepApi,
  days: number,
): Promise<void> {
  api.passDays(days);
  await page.clock.setFixedTime(api.now());
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

export async function expectMistakes(
  page: Page,
  api: MockCertPrepApi,
  questions: readonly CompleteQuestion[],
): Promise<void> {
  const wrongAnswers = api.wrongAnswers();
  expect(wrongAnswers).toHaveLength(questions.length);
  await openMistakes(page);
  const list = page.getByRole('radiogroup', { name: 'Mistakes' });
  await expect(list.getByRole('radio')).toHaveCount(questions.length);
  await expect(
    page.getByText(
      'Answer a question correctly after 1, 3 and 7 days, and it leaves this page. A wrong answer starts over.',
      { exact: true },
    ),
  ).toBeVisible();

  for (const question of questions) {
    const wrongAnswer = wrongAnswers.find(
      (candidate) => candidate.question_id === question.id,
    );
    await list.getByRole('radio', { name: question.question }).check();
    await expect(chosenMistake(page)).toHaveText(question.question);

    const detail = page.locator('app-mistake-detail');
    const excerpt = detail.locator('blockquote');
    await expect(detail.locator('app-choice-list')).toHaveCount(0);
    await expect(excerpt).toHaveCount(0);
    await detail.getByRole('button', { name: 'Show the answer' }).click();

    await expect(
      detail.getByRole('radio', { name: `${question.answer} Correct answer` }),
    ).toBeDisabled();
    await expect(
      detail.getByRole('radio', {
        name: `${wrongAnswer?.selected_answer} Your answer`,
      }),
    ).toBeChecked();
    if (question.source_excerpt !== null) {
      await expect(excerpt).toHaveText(question.source_excerpt);
    }
    await expectRationale(detail.locator('app-rationale'), question);
    // The English interface offers no explanation by the AI.
    await expect(page.getByRole('button', { name: 'the AI' })).toHaveCount(0);
  }
}

export function wrongChoiceForQuestion(question: CompleteQuestion): string {
  const wrongChoice = question.choices.find((choice) => choice !== question.answer);
  if (wrongChoice === undefined) {
    throw new Error(`Question ${question.id} does not have a wrong choice.`);
  }
  return wrongChoice;
}

async function expectCurrentSessionVisible(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  await expect.poll(() => api.currentSession()?.id ?? null).not.toBeNull();
  const session = api.currentSession();
  expect(session).not.toBeNull();
  await expect(answerSheet(page).getByRole('button')).toHaveCount(
    session?.question_ids.length ?? 0,
  );
}
