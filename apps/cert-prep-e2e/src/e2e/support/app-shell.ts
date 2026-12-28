// The parts of the application around the pages: the project choice, the way
// from one page to another, the settings and the desktop host. The journeys
// use these functions, so a change of the navigation is a change here only.
import { expect, type Locator, type Page } from '@playwright/test';
import type { ProjectRead } from '@cert-prep/api';

type NamedProject = Pick<ProjectRead, 'id' | 'name'>;

export function projectSelect(page: Page): Locator {
  return page.getByRole('combobox', { name: 'Project', exact: true });
}

export function newProjectButton(page: Page): Locator {
  return page
    .getByRole('banner')
    .getByRole('button', { name: 'New project', exact: true });
}

function mainPages(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main pages' });
}

/** The form in the page while there is no project, else in its dialog. */
export async function openProjectForm(page: Page): Promise<Locator> {
  const form = page.getByTestId('project-create-form');
  await expect(projectSelect(page).or(form)).toBeVisible();
  if (!(await form.isVisible())) {
    await newProjectButton(page).click();
    await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
  }
  return form;
}

export async function createProject(
  page: Page,
  project: NamedProject & Pick<ProjectRead, 'description'>,
): Promise<void> {
  const form = await openProjectForm(page);
  await form.getByLabel('Name').fill(project.name);
  await form.getByLabel('Description').fill(project.description);
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form).toBeHidden();
  await expectSelectedProject(page, project);
}

export async function selectProject(
  page: Page,
  project: NamedProject,
): Promise<void> {
  await projectSelect(page).selectOption({ label: project.name });
  await expectSelectedProject(page, project);
}

export async function expectSelectedProject(
  page: Page,
  project: NamedProject,
): Promise<void> {
  await expect(projectSelect(page)).toHaveValue(project.id);
}

async function openDestination(
  page: Page,
  name: 'Sources' | 'Practice' | 'Mistakes' | 'Settings',
): Promise<void> {
  // A count of sources or mistakes may follow the name.
  const link = mainPages(page).getByRole('link', {
    name: new RegExp(`^${name}( \\d+)?$`),
  });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
}

export async function openSources(page: Page): Promise<void> {
  await openDestination(page, 'Sources');
  await expect(page).toHaveURL(/\/sources$/);
}

export async function openCapture(page: Page): Promise<void> {
  await openSources(page);
  await page.getByRole('link', { name: 'Capture Workbench' }).click();
  await expect(page).toHaveURL(/\/sources\/capture$/);
}

export async function openWholeSource(page: Page): Promise<void> {
  await openDestination(page, 'Practice');
  await page.getByRole('button', { name: 'Whole source', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Whole source' }),
  ).toBeVisible();
}

export async function openRandomDraw(page: Page): Promise<void> {
  await openDestination(page, 'Practice');
  await page.getByRole('button', { name: 'Random draw', exact: true }).click();
  await expectRandomDraw(page);
}

export async function expectRandomDraw(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { name: 'Random draw', level: 1 }),
  ).toBeVisible();
}

export async function openMistakes(page: Page): Promise<void> {
  await openDestination(page, 'Mistakes');
  await expect(page).toHaveURL(/\/mistakes$/);
  await expect(
    page.getByRole('heading', { name: 'Wrong-answer retry', exact: true }),
  ).toBeVisible();
}

export async function openMistakesSummary(page: Page): Promise<void> {
  await openMistakes(page);
  await page.getByRole('link', { name: 'Wrong-answer summary' }).click();
  await expect(page).toHaveURL(/\/mistakes\/summary$/);
  await expect(
    page.getByRole('heading', { name: 'Wrong-answer summary', exact: true }),
  ).toBeVisible();
}

/** Opens the application on the page of the local service and the devices. */
export async function gotoRuntimeSettings(page: Page): Promise<void> {
  await page.goto('/settings');
  await expectRuntimeSettings(page);
}

export async function expectRuntimeSettings(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/settings$/);
  await expect(
    page.getByRole('heading', { name: 'Manage runtime' }),
  ).toBeVisible();
}

/** From any page to the language, the local service and the version. */
export async function openSettings(page: Page): Promise<void> {
  await openDestination(page, 'Settings');
  await expectRuntimeSettings(page);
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
