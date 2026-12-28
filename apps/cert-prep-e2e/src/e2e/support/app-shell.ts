// The parts of the application around the pages: the project choice, the way
// from one page to another, the settings and the desktop host. The journeys
// use these functions, so a change of the navigation is a change here only.
import { expect, type Page } from '@playwright/test';
import type { ProjectRead } from '@cert-prep/api';

export async function createProject(
  page: Page,
  project: Pick<ProjectRead, 'name' | 'description'>,
): Promise<void> {
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByLabel('Name').fill(project.name);
  await page.getByLabel('Description').fill(project.description);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expectSelectedProject(page, project);
}

export async function selectProject(
  page: Page,
  project: Pick<ProjectRead, 'name'>,
): Promise<void> {
  await page.getByRole('button', { name: new RegExp(project.name) }).click();
  await expectSelectedProject(page, project);
}

export async function expectSelectedProject(
  page: Page,
  project: Pick<ProjectRead, 'name'>,
): Promise<void> {
  await expect(
    page.locator('.project-list-item.is-selected', { hasText: project.name }),
  ).toBeVisible();
}

export async function openSources(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Questions', exact: true }).click();
  await expect(page).toHaveURL(/\/questions$/);
}

export async function openCapture(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Capture Workbench' }).click();
  await expect(page).toHaveURL(/\/capture$/);
}

export async function openWholeSource(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Whole source' }).click();
  await expect(
    page.getByRole('heading', { name: 'Whole source' }),
  ).toBeVisible();
}

export async function openRandomDraw(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Random draw' }).click();
  await expectRandomDraw(page);
}

export async function expectRandomDraw(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { name: 'Random draw', level: 2 }),
  ).toBeVisible();
}

export async function openMistakes(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Wrong-answer retry' }).click();
  await expect(page).toHaveURL(/\/wrong-answer-retry$/);
  await expect(
    page.getByRole('heading', { name: 'Wrong-answer retry', exact: true }),
  ).toBeVisible();
}

export async function openMistakesSummary(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Wrong-answer summary' }).click();
  await expect(page).toHaveURL(/\/wrong-answers\/summary$/);
  await expect(
    page.getByRole('heading', { name: 'Wrong-answer summary', exact: true }),
  ).toBeVisible();
}

/** Opens the application on the page of the local service and the devices. */
export async function gotoRuntimeSettings(page: Page): Promise<void> {
  await page.goto('/runtime');
  await expectRuntimeSettings(page);
}

export async function expectRuntimeSettings(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/runtime$/);
  await expect(
    page.getByRole('heading', { name: 'Manage runtime' }),
  ).toBeVisible();
}

/** From any page to the controls of the local service. */
export async function openRuntimeSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Manage runtime' }).click();
}

export async function closeRuntimeSettings(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
}

/** From any page to the version, the notes about it and the documents. */
export async function openAbout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'About Cert Prep' }).click();
}

type HostAnswers = Readonly<Record<string, unknown>>;

/**
 * Makes the page believe it runs in the desktop host. A command answers with
 * the entry of its name; of a list, each call takes the next entry and the
 * last one stays.
 */
export async function installMockDesktopHost(
  page: Page,
  answers: HostAnswers,
): Promise<void> {
  await page.addInitScript((initial: HostAnswers) => {
    const calls = new Map<string, number>();
    const invoke = async (command: string): Promise<unknown> => {
      if (!(command in initial)) {
        throw new Error(`The mocked desktop host has no command ${command}.`);
      }
      const answer = initial[command];
      if (!Array.isArray(answer)) return answer;
      const call = calls.get(command) ?? 0;
      calls.set(command, call + 1);
      return answer[Math.min(call, answer.length - 1)];
    };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke } });
  }, answers);
}
