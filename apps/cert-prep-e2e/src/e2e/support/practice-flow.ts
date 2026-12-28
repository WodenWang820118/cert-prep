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
  openMistakesSummary,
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
    await expect(page.getByRole('status')).toHaveText(
      isRight ? 'Correct' : 'Not correct',
    );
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

export async function retryWrongAnswerUntilItIsCleared(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const question = api.question;
  const wrongAnswer = api
    .wrongAnswers()
    .find((candidate) => candidate.question_id === question.id);
  expect(wrongAnswer).toBeDefined();

  // A right answer on the day of the mistake changes nothing; the ones after 1,
  // 3 and 7 days clear it.
  for (const days of [0, 1, 3, 7]) {
    api.passDays(days);
    expect(api.wrongAnswers()).toMatchObject([
      { attempt_id: wrongAnswer?.attempt_id, is_due: days > 0 },
    ]);
    await openMistakes(page);
    await expect(page.getByText('1 recorded')).toBeVisible();
    await page
      .locator('article.wrong-answer-card')
      .filter({ hasText: question.question })
      .getByRole('button', { name: 'Retry' })
      .click();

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
  await expect(
    page.getByText(
      'Wrong answers will appear here after a practice attempt needs review.',
    ),
  ).toBeVisible();
  expect(api.wrongAnswerSummary().current_wrong_count).toBe(0);
  expect(api.wrongAnswerSummary().cleared_count).toBe(1);
}

export async function startRetryForAllWrongAnswers(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const questions = api.playableQuestions.slice(0, 2);
  await completePracticeQuestions(page, api, questions, wrongChoiceForQuestion);
  const wrongAttemptIds = api
    .wrongAnswers()
    .map((wrongAnswer) => wrongAnswer.attempt_id);
  expect(wrongAttemptIds).toHaveLength(questions.length);

  await openMistakes(page);
  await expect(page.getByText(`${questions.length} recorded`)).toBeVisible();
  await page.getByRole('button', { name: 'Start wrong-answer retry' }).click();

  await expect(answerSheet(page)).toBeVisible();
  await expect
    .poll(() => api.practiceSessionPayload())
    .toMatchObject({
      mode: 'review_retry',
      wrong_attempt_ids: wrongAttemptIds,
      question_count: questions.length,
    });

  await completePracticeQuestions(
    page,
    api,
    questions,
    (question) => question.answer,
  );
  // Right on the day of the mistake: every one still waits for its first review.
  expect(api.wrongAnswers()).toMatchObject(
    questions.map(() => ({ review_days_done: 0, is_due: false })),
  );
}

export async function expectWrongAnswerSummary(
  page: Page,
  api: MockCertPrepApi,
): Promise<void> {
  const wrongAnswers = api.wrongAnswers();
  expect(wrongAnswers.length).toBeGreaterThan(0);
  await openMistakesSummary(page);
  await expect(page.getByText('Project weakness analysis')).toBeVisible();
  await expect(
    page.locator('.summary-kpis').getByText('Current Wrong', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText('Weak Areas By Source')).toBeVisible();
  await expect(page.getByText('Answer Patterns')).toBeVisible();
  await expect(
    page.locator('.weak-area-list').getByText(api.source.filename).first(),
  ).toBeVisible();

  const summary = api.wrongAnswerSummary();
  await expect(
    page
      .locator('.summary-kpis div')
      .filter({ hasText: 'Current Wrong' })
      .getByText(String(summary.current_wrong_count), { exact: true }),
  ).toBeVisible();
  for (const wrongAnswer of wrongAnswers) {
    await expect(
      page.getByText(`Page ${wrongAnswer.citation_page}`).first(),
    ).toBeVisible();
    await expect(page.getByText(wrongAnswer.selected_answer).first()).toBeVisible();
    await expect(
      page.getByText(wrongAnswer.correct_answer ?? '').first(),
    ).toBeVisible();
  }
}

export async function startWrongAnswerSummaryWeakAreaRetry(
  page: Page,
  api: MockCertPrepApi,
  area: {
    readonly sourceId: string;
    readonly citationPage: number;
  },
): Promise<void> {
  const matchingAttemptIds = api
    .wrongAnswers()
    .filter(
      (wrongAnswer) =>
        wrongAnswer.source_id === area.sourceId &&
        wrongAnswer.citation_page === area.citationPage,
    )
    .map((wrongAnswer) => wrongAnswer.attempt_id);
  expect(matchingAttemptIds).toHaveLength(1);

  await page
    .locator('.weak-area-row')
    .filter({ hasText: `Page ${area.citationPage}` })
    .getByRole('button', { name: 'Retry 1 question' })
    .click();
  await expect(answerSheet(page)).toBeVisible();
  await expect
    .poll(() => api.practiceSessionPayload())
    .toMatchObject({
      mode: 'review_retry',
      wrong_attempt_ids: matchingAttemptIds,
      question_count: matchingAttemptIds.length,
    });
}

export async function expectWrongAnswerRetry(
  page: Page,
  api: MockCertPrepApi,
  questions: readonly CompleteQuestion[],
): Promise<void> {
  const wrongAnswers = api.wrongAnswers();
  expect(wrongAnswers).toHaveLength(questions.length);
  await openMistakes(page);
  await expect(page.getByText(`${questions.length} recorded`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();

  for (const question of questions) {
    const wrongAnswer = wrongAnswers.find(
      (candidate) => candidate.question_id === question.id,
    );
    expect(wrongAnswer).toBeDefined();
    const card = page.locator('article.wrong-answer-card').filter({
      hasText: question.question,
    });
    const selectedAnswerPanel = card.getByRole('region', {
      name: /your answer|selected answer/i,
    });
    const correctAnswerPanel = card.getByRole('region', {
      name: 'Correct answer',
    });
    const rationalePanel = card.getByRole('region', { name: 'Rationale' });
    const sourcePanel = card.getByRole('region', {
      name: /source|source excerpt/i,
    });

    await expect(card).toBeVisible();
    await expect(
      card.getByText(`Page ${question.citation_page ?? 'n/a'}`),
    ).toBeVisible();
    await expect(selectedAnswerPanel).toBeVisible();
    await expect(
      selectedAnswerPanel.getByText(wrongAnswer?.selected_answer ?? '', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(correctAnswerPanel).toBeVisible();
    await expect(
      correctAnswerPanel.getByText(question.answer, { exact: true }),
    ).toBeVisible();
    await expectRationale(rationalePanel, question);
    if (question.source_excerpt !== null) {
      await expect(sourcePanel.getByText(question.source_excerpt)).toBeVisible();
    }
    // The AI explains only from words it did not write itself.
    await expect(
      card.getByRole('button', { name: 'Discuss mistake with AI' }),
    ).toHaveCount(question.rationale_origin === 'model' ? 0 : 1);
  }

  await expect(
    page.getByText(
      'Answer a question correctly after 1, 3 and 7 days, and it leaves this page.',
      { exact: true },
    ),
  ).toBeVisible();
  const explainable = wrongAnswers.filter(
    (wrongAnswer) => wrongAnswer.rationale_origin !== 'model',
  );
  expect(explainable).not.toHaveLength(0);
  for (const wrongAnswer of explainable) {
    await expectWrongAnswerExplanation(page, api, wrongAnswer);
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

async function expectWrongAnswerExplanation(
  page: Page,
  api: MockCertPrepApi,
  wrongAnswer: ReturnType<MockCertPrepApi['wrongAnswers']>[number],
): Promise<void> {
  const card = page.locator('article.wrong-answer-card').filter({
    hasText: wrongAnswer.question,
  });

  await card.getByRole('button', { name: 'Discuss mistake with AI' }).click();
  const madeFor = () =>
    api
      .wrongAnswerExplanations()
      .find((candidate) => candidate.attempt_id === wrongAnswer.attempt_id);
  await expect.poll(madeFor).toBeDefined();

  const explanation = madeFor();
  await expect(card.getByText(explanation?.why_correct ?? '')).toBeVisible();
  await expect(
    card.getByText(`Next time: ${explanation?.check_next_time}`),
  ).toBeVisible();
}
