/**
 * What a learner does with a new file, through the interface alone: make a
 * project, choose the files, wait, ask for more questions, practise. The
 * service is asked beside it only to know when the waiting is over.
 */
import type { Page, Response } from '@playwright/test';

import { requestJson, type ServiceAccess } from '../real-engines/journey.mts';
import { recordOf } from '../real-engines/run.mts';
import type { ShownQuestion } from './comparison.mts';

export const FINISHED_SOURCE = new Set(['ready', 'no_text_detected', 'extraction_failed', 'transcription_failed', 'canceled']);
export const FINISHED_JOB = new Set(['succeeded', 'skipped_provider_unavailable', 'skipped_missing_model', 'failed', 'canceled']);
const LARGEST_PRACTICE = 100;
const SHOWS_THE_SOURCE_MS = 10_000;

export interface Statement {
  readonly afterMs: number;
  readonly text: string;
}

/** Collects what goes wrong in the page without a word on the screen. */
export class PageErrors {
  readonly found: string[] = [];

  constructor(page: Page) {
    page.on('console', (message) => {
      if (message.type() === 'error') this.found.push(`console: ${message.text().slice(0, 200)}`);
    });
    page.on('pageerror', (error) => this.found.push(`page: ${error.message.slice(0, 200)}`));
    page.on('response', (response) => {
      if (response.status() >= 400) this.found.push(`HTTP ${response.status()} ${response.request().method()} ${withoutIds(new URL(response.url()).pathname)}`);
    });
  }
}

export function withoutIds(path: string): string {
  return path.replaceAll(/[0-9a-f]{8}-?[0-9a-f-]{20,}/gu, ':id');
}

export function itemsOf(body: unknown): readonly Record<string, unknown>[] {
  const items = recordOf(body)?.['items'];
  return Array.isArray(items) ? items.map(recordOf).filter((item) => item !== null) : [];
}

export async function listOf(service: ServiceAccess, path: string): Promise<readonly Record<string, unknown>[]> {
  const { status, body } = await requestJson(service, 'GET', path);
  if (status !== 200) throw new Error(`GET ${withoutIds(path)} answered HTTP ${status}.`);
  return itemsOf(body);
}

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function openEmptyApp(page: Page, address: string, service: ServiceAccess): Promise<void> {
  await page.addInitScript(
    ([baseUrl, token]) => {
      localStorage.setItem('certPrepApiBaseUrl', baseUrl ?? '');
      localStorage.setItem('certPrepApiToken', token ?? '');
      localStorage.setItem('certPrepLanguage', 'en');
    },
    [service.apiBase, service.token],
  );
  await page.goto(address);
}

export async function createProject(page: Page, name: string): Promise<string> {
  const form = page.getByTestId('project-create-form');
  await form.getByLabel('Name').fill(name);
  const answered = page.waitForResponse((response) => isAnswer(response, 'POST', /\/projects$/u));
  await form.getByRole('button', { name: 'Create project' }).click();
  const id = recordOf(await (await answered).json())?.['id'];
  if (typeof id !== 'string') throw new Error('The project was not created.');
  await form.waitFor({ state: 'hidden' });
  return id;
}

function isAnswer(response: Response, method: string, path: RegExp): boolean {
  return response.request().method() === method && path.test(new URL(response.url()).pathname);
}

async function openPage(page: Page, name: 'Sources' | 'Practice'): Promise<void> {
  await page.getByRole('navigation', { name: 'Main pages' }).getByRole('link', { name: new RegExp(`^${name}( \\d+)?$`, 'u') }).click();
}

/** The sentences about the state of the source, the files and the questions, as far as they are fixed texts of the app. */
export async function visibleStatements(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const places = [
      '#source-status-heading',
      '#source-status-heading + p',
      '[aria-label="Selected source file upload status"] [data-slot="badge"], [aria-label="Selected source file upload status"] p + p',
      '[data-testid="question-generation-status"] > div:first-child > p',
      'main [role="alert"]',
    ];
    return places.flatMap((place) => [...document.querySelectorAll<HTMLElement>(place)].map((element) => element.innerText.trim().replaceAll(/\s+/gu, ' '))).filter(Boolean);
  });
}

export interface ImportResult {
  readonly statements: readonly Statement[];
  /** The place over each visible part of the source: a page or a time range. Null without a page. */
  readonly places: readonly string[] | null;
  /** From the press on "Upload files" until the interface offers a practice. */
  readonly practiceOfferedMs: number | null;
  readonly finishedMs: number | null;
}

function visiblePlaces(page: Page): Promise<readonly string[]> {
  return page.locator('.workbench-preview-chunk > strong').allInnerTexts();
}

async function isFinished(service: ServiceAccess, projectId: string): Promise<{ readonly finished: boolean; readonly state: string }> {
  const sources = await listOf(service, `/projects/${projectId}/sources`);
  const jobs = await Promise.all(sources.map((source) => listOf(service, `/projects/${projectId}/sources/${String(source['id'])}/question-jobs`)));
  const finished = sources.every((source) => FINISHED_SOURCE.has(String(source['status']))) && jobs.flat().every((job) => FINISHED_JOB.has(String(job['status'])));
  const state = JSON.stringify([sources.map((source) => [source['status'], source['question_count']]), jobs.map((list) => list.length)]);
  return { finished, state };
}

/** Uploads the files together and waits until nothing changes any more. */
export async function importFiles(
  page: Page,
  service: ServiceAccess,
  input: { readonly projectId: string; readonly paths: readonly string[]; readonly language: string; readonly timeoutMs: number },
): Promise<ImportResult> {
  await openPage(page, 'Sources');
  await page.getByLabel('Source language').selectOption(input.language);
  await page.locator('#sourceFiles').setInputFiles([...input.paths]);
  const statements: Statement[] = [];
  let practiceOfferedMs: number | null = null;
  const started = Date.now();
  const upload = page.getByRole('button', { name: 'Upload files', exact: true });
  if (await upload.isEnabled()) await upload.click();
  let quiet = 0;
  let last = '';
  while (Date.now() - started < input.timeoutMs) {
    const afterMs = Date.now() - started;
    for (const text of await visibleStatements(page)) if (!statements.some((known) => known.text === text)) statements.push({ afterMs, text });
    if (practiceOfferedMs === null && (await page.getByTestId('question-practice-link').isVisible())) practiceOfferedMs = afterMs;
    const uploading = await page.getByText('Uploading', { exact: true }).or(page.getByText('Waiting to upload', { exact: true })).count();
    const { finished, state } = await isFinished(service, input.projectId);
    quiet = finished && uploading === 0 && state === last ? quiet + 1 : 0;
    last = state;
    // Question jobs begin a moment after the source is ready.
    if (quiet >= 8) return { statements, places: await visiblePlaces(page), practiceOfferedMs, finishedMs: afterMs - 8_000 };
    await delay(1_000);
  }
  return { statements, places: await visiblePlaces(page), practiceOfferedMs, finishedMs: null };
}

export interface AskedRound {
  readonly source: number;
  readonly status: string;
  readonly generated: number;
  readonly tookMs: number;
}

/** Asks each source for questions, once more as long as new ones come. */
export async function askForQuestions(
  page: Page,
  service: ServiceAccess,
  input: { readonly projectId: string; readonly rounds: number; readonly questions: number; readonly timeoutMs: number },
): Promise<readonly AskedRound[]> {
  const sources = await listOf(service, `/projects/${input.projectId}/sources`);
  const rounds: AskedRound[] = [];
  const deadline = Date.now() + input.timeoutMs;
  for (const [index, source] of sources.entries()) {
    const library = page.getByLabel('Project source library');
    if (await library.isVisible()) await library.selectOption(String(source['id']));
    const generate = page.getByTestId('question-generate');
    // A chosen source shows its older state until it is read again.
    if (source['status'] === 'ready') await generate.waitFor({ timeout: SHOWS_THE_SOURCE_MS }).catch(() => undefined);
    for (let round = 0; round < input.rounds && Date.now() < deadline; round += 1) {
      await delay(500);
      if (!(await generate.isVisible())) break;
      const asked = await askOnce(page, service, `/projects/${input.projectId}/sources/${String(source['id'])}/question-generations`, { questions: input.questions, deadline });
      rounds.push({ source: index + 1, ...asked });
      if (asked.generated === 0) break;
    }
  }
  return rounds;
}

const GENERATION_DONE = ['succeeded', 'failed', 'canceled'];

/** Waits for the end of a generation, whose state the first answer already tells. */
export async function generationResult(
  service: ServiceAccess,
  path: string,
  begun: Readonly<Record<string, unknown>> | null,
  deadline: number,
): Promise<{ readonly status: string; readonly generated: number }> {
  const done = (operation: Readonly<Record<string, unknown>> | null): boolean => GENERATION_DONE.includes(String(operation?.['status']));
  const id = begun?.['id'];
  // An answer that never became a job has nothing to wait for.
  if ((typeof id !== 'string' || id === '') && !done(begun)) return { status: 'failed', generated: 0 };
  let operation = begun;
  const generated = (): number => Number(operation?.['generated_count'] ?? 0);
  while (!done(operation)) {
    if (Date.now() > deadline) return { status: 'time limit', generated: generated() };
    await delay(1_000);
    operation = recordOf((await requestJson(service, 'GET', `${path}/${String(id)}`)).body);
  }
  return { status: String(operation?.['status']), generated: generated() };
}

async function askOnce(page: Page, service: ServiceAccess, path: string, { questions, deadline }: { readonly questions: number; readonly deadline: number }): Promise<Omit<AskedRound, 'source'>> {
  const count = page.getByLabel('Question count');
  await count.fill(String(questions));
  await count.blur();
  const started = Date.now();
  const answered = page.waitForResponse((response) => isAnswer(response, 'POST', /\/question-generations$/u));
  await page.getByTestId('question-generate').click();
  const result = await generationResult(service, path, recordOf(await (await answered).json()), deadline);
  if (result.status !== 'time limit') await page.getByText('Preparing questions...', { exact: true }).waitFor({ state: 'hidden' });
  return { ...result, tookMs: Date.now() - started };
}

async function readShown(page: Page): Promise<Pick<ShownQuestion, 'stem' | 'choices' | 'textBeforeAnswer' | 'saysPassageNotRead'>> {
  const card = page.locator('.practice-question-card');
  return {
    stem: await card.locator('h1').innerText(),
    choices: await card.locator('.choice-text').allInnerTexts(),
    // The passage stands beside the card.
    textBeforeAnswer: await page.locator('.practice-session-content').innerText(),
    saysPassageNotRead: await page.locator('#passage-not-read').isVisible(),
  };
}

async function answerShown(page: Page, id: string, choose: (id: string, choices: readonly string[]) => number): Promise<ShownQuestion> {
  const shown = await readShown(page);
  const card = page.locator('.practice-question-card');
  const chosen = choose(id, shown.choices);
  await card.locator(`label[for="practice-choice-${chosen}"]`).click();
  await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
  const grade = card.locator('[role="status"] h2');
  await grade.waitFor();
  const said = (await grade.innerText()).trim();
  const source = card.locator('app-source-quote figcaption');
  return {
    id,
    ...shown,
    chosen,
    source: (await source.count()) > 0 ? await source.innerText() : null,
    inferredMark: (await card.locator('app-ai-inferred-answer-badge').innerText()).trim() !== '',
    grade: said === 'Correct' ? 'right' : said === 'Not correct' ? 'wrong' : null,
  };
}

/** Practises every question once. `choose` gives the choice to press. */
export async function practiseEverything(
  page: Page,
  input: { readonly timeoutMs: number; readonly choose: (id: string, choices: readonly string[]) => number },
): Promise<readonly ShownQuestion[]> {
  await openPage(page, 'Practice');
  const start = page.getByRole('button', { name: 'Start practice', exact: true });
  await start.or(page.getByRole('link', { name: 'Go to Sources' })).first().waitFor();
  if (!(await start.isVisible())) return [];
  await page.getByLabel('Number of questions').fill(String(LARGEST_PRACTICE));
  await page.getByLabel('Number of questions').blur();
  const answered = page.waitForResponse((response) => isAnswer(response, 'POST', /\/practice-sessions$/u));
  await start.click();
  const ids = recordOf(await (await answered).json())?.['question_ids'];
  if (!Array.isArray(ids)) throw new Error('The practice did not start.');
  const deadline = Date.now() + input.timeoutMs;
  const shown: ShownQuestion[] = [];
  for (const [index, id] of ids.entries()) {
    if (Date.now() > deadline) break;
    await page.getByText(`Question ${index + 1} of ${ids.length}`, { exact: true }).waitFor();
    shown.push(await answerShown(page, String(id), input.choose));
    await page.getByRole('button', { name: index + 1 < ids.length ? 'Next question' : 'See the result', exact: true }).click();
  }
  return shown;
}
