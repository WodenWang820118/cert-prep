// What the parts around the pages must keep doing whatever they look like: the
// choice of the project, the way to every function, and the notices of the
// local service, an update and a failed request.
import { expect, test } from '@playwright/test';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
} from '../support/mock-api';
import {
  createProject,
  expectRuntimeSettings,
  expectSelectedProject,
  installMockDesktopHost,
  openCapture,
  openMistakes,
  openProjectForm,
  openPractice,
  openSettings,
  openSources,
  newProjectButton,
  projectSelect,
  selectProject,
} from '../support/app-shell';
import {
  comeBackAfterDays,
  completePracticeQuestions,
  seedMockApiConfig,
  startRandomDraw,
  uploadSourceAndExpectQuestion,
  wrongChoiceForQuestion,
} from '../support/practice-flow';

test('keeps the chosen project over pages and a restart', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);
  await uploadSourceAndExpectQuestion(page, api);
  await createProject(page, api.secondaryProject);
  await expect(page.getByText(api.question.question)).toBeHidden();

  await selectProject(page, api.project);
  await expect(page.getByText(api.question.question)).toBeVisible();
  await openMistakes(page);
  await expectSelectedProject(page, api.project);

  await page.reload();
  await expectSelectedProject(page, api.project);
  await openSources(page);
  await expect(page.getByText(api.question.question)).toBeVisible();
});

test('reaches every page and function', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.goto('/');
  await createProject(page, api.project);

  await openSources(page);
  await uploadSourceAndExpectQuestion(page, api);
  await expect(page.getByTestId('question-generate')).toBeVisible();
  await openCapture(page);
  await expect(
    page.getByRole('heading', { name: 'Capture Workbench', exact: true }),
  ).toBeVisible();
  await openPractice(page);
  await expect(page.getByRole('radio', { name: 'One source' })).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Start practice' }),
  ).toBeEnabled();
  await openMistakes(page);
  await expect(page.getByText('There are no mistakes.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Practice' })).toBeVisible();

  await openSettings(page);
  await expect(page.getByText('Python backend')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh all' })).toBeEnabled();
  await expect(
    page.getByRole('heading', { name: /^Cert Prep \d+\.\d+\.\d+/ }),
  ).toBeVisible();
  await expect(
    page.getByText('This Windows 11 x64 public alpha is not code-signed.'),
  ).toBeVisible();
  await expect(page.getByText(/remain on this device/)).toBeVisible();
  for (const document of [
    'README.md',
    'PRIVACY.md',
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'CHANGELOG.md',
  ]) {
    await expect(
      page.locator(`a[href="legal/${document}"]`).first(),
    ).toBeVisible();
  }
});

test('says what failed until a later request works', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  let refusals = 1;
  await page.route(`${apiBaseUrl}/projects`, async (route) => {
    if (route.request().method() === 'POST' && refusals > 0) {
      refusals -= 1;
      await route.fulfill({
        status: 500,
        headers: { 'access-control-allow-origin': '*' },
        json: { code: 'storage_failed', message: 'The disk is full.' },
      });
      return;
    }
    await route.fallback();
  });
  await page.goto('/');
  const form = await openProjectForm(page);
  await form.getByLabel('Name').fill(api.project.name);
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('alert')).toContainText('The disk is full.');
  await expect(form.getByLabel('Name')).toHaveValue(api.project.name);

  await form.getByRole('button', { name: 'Create project' }).click();
  await expectSelectedProject(page, api.project);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('has only the form until there is a project', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.goto('/');
  await expect(page).toHaveURL(/\/practice$/);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading')).toHaveText(['Create project']);
  await expect(main.getByRole('button')).toHaveText(['Create project']);
  await expect(projectSelect(page)).toHaveCount(0);

  // The keyboard alone: name, description, button.
  await main.getByLabel('Name').press('Tab');
  await expect(main.getByLabel('Description')).toBeFocused();
  await main.getByLabel('Name').fill(api.project.name);
  await main.getByLabel('Name').press('Enter');
  await expectSelectedProject(page, api.project);
  await expect(main.getByRole('heading', { level: 1 })).toHaveText(
    'What will you practise today?',
  );
  await expect(main).toBeFocused();
});

test('gives the focus back to the button of the form, or to the page of the new project', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.route(`${apiBaseUrl}/projects`, async (route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('Refused')) return route.fallback();
    await route.fulfill({
      status: 500,
      headers: { 'access-control-allow-origin': '*' },
      json: { code: 'storage_failed', message: 'The disk is full.' },
    });
  });
  await page.goto('/');
  await createProject(page, api.project);

  await expect(projectSelect(page).locator('option')).toHaveText([
    api.project.name,
  ]);
  const form = await openProjectForm(page);
  await expect(form.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(newProjectButton(page)).toBeFocused();

  await openProjectForm(page);
  await form.getByLabel('Name').fill('Refused');
  await form.getByLabel('Name').press('Enter');
  await expect(form.getByRole('alert')).toHaveText('The disk is full.');
  await form.getByLabel('Name').fill(api.secondaryProject.name);
  await form.getByLabel('Name').press('Enter');
  await expect(form).toBeHidden();
  await expectSelectedProject(page, api.secondaryProject);
  await expect(page.getByRole('main')).toBeFocused();
});

test('counts the sources and the mistakes that are due beside their names', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.goto('/');
  await createProject(page, api.project);
  const links = page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('link');
  await expect(links).toHaveText(['Sources', 'Practice', 'Mistakes', 'Settings']);

  await openSources(page);
  await uploadSourceAndExpectQuestion(page, api);
  await startRandomDraw(page, api, 1);
  await expect(links.nth(1)).toHaveAttribute('aria-current', 'page');
  await completePracticeQuestions(page, api, [api.question], wrongChoiceForQuestion);
  await expect.poll(() => api.wrongAnswers()).toHaveLength(1);
  // Not due before the next day; a 0 would read as no mistakes at all.
  const today = [/^\s*Sources\s*1\s*$/, 'Practice', 'Mistakes', 'Settings'];
  await expect(links).toHaveText(today);

  // The page is open since then, and it is not the one of the mistakes.
  await comeBackAfterDays(page, api, 1);
  await expect(links.nth(2)).toHaveText(/^\s*Mistakes\s*1\s*$/);
  await expect(links.nth(2)).toHaveAccessibleName('Mistakes, 1 to review today');

  await openMistakes(page);
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await expect(page.locator('app-mistake-answer')).toBeVisible();
  await expect(links).toHaveText(today);
  await expect(links.nth(2)).toHaveAccessibleName('Mistakes');

  await comeBackAfterDays(page, api, 1);
  await expect(links.nth(2)).toHaveAccessibleName('Mistakes, 1 to review today');
  await page.getByRole('button', { name: 'Start review' }).click();
  await page.getByRole('radio', { name: api.question.answer }).check();
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await expect(links).toHaveText(today);
});

test('opens a page at its top, also from the middle of a long one', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.setViewportSize({ width: 400, height: 480 });
  await page.goto('/');
  await createProject(page, api.project);
  // Both pages are loaded and longer than the window.
  await openSettings(page);
  await openSources(page);
  const scrolled = () => page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo(0, 60));
  await expect.poll(scrolled).toBe(60);

  // An event, because the browser driver may scroll before its own click.
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('link', { name: 'Settings' })
    .dispatchEvent('click');
  await expectRuntimeSettings(page);
  await expect.poll(scrolled).toBe(0);
});

test('keeps every target large enough in a narrow window', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await createProject(page, api.project);
  const header = page.getByRole('banner');
  for (const target of await header.locator('a, select, button').all()) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test('keeps the bar in one row at 720 pixels', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto('/');
  await createProject(page, api.project);
  const targets = page.getByRole('banner').locator('a, select, button');
  await expect(targets).toHaveCount(6);
  const boxes = await targets.evaluateAll((elements) =>
    elements.map((element) => {
      const { top, height } = element.getBoundingClientRect();
      return { top, height };
    }),
  );
  expect(Math.min(...boxes.map(({ height }) => height))).toBeGreaterThanOrEqual(44);
  const middles = boxes.map(({ top, height }) => top + height / 2);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2);
});

test.describe('in the desktop host', () => {
  const noUpdate = {
    phase: 'idle',
    runtimes: [],
    completed: 0,
    total: 0,
    estimatedSeconds: null,
    error: null,
  };

  test('leads to the installation while the local service is missing', async ({
    page,
  }) => {
    await installMockCertPrepApi(page);
    await seedMockApiConfig(page, apiBaseUrl, devToken);
    await installMockDesktopHost(page, {
      runtime_update_status: noUpdate,
      backend_runtime_status: {
        kind: 'python_backend',
        label: 'Python backend',
        available: false,
        running: false,
        status: 'missing',
        detail: 'Python backend runtime is missing.',
        unavailableReason: 'python_runtime_missing',
      },
    });
    await page.goto('/');
    await expectRuntimeSettings(page);
    await page.getByRole('button', { name: 'Install runtime' }).click();
    const consent = page.getByRole('dialog');
    await expect(consent).toBeVisible();
    await consent.getByRole('button', { name: 'Cancel' }).click();
    await expect(consent).toBeHidden();
  });

  test('shows an update of the local service until it is dismissed', async ({
    page,
  }) => {
    await installMockCertPrepApi(page);
    await seedMockApiConfig(page, apiBaseUrl, devToken);
    const update = {
      phase: 'applying',
      runtimes: ['python_backend'],
      completed: 0,
      total: 1,
      estimatedSeconds: 3,
      error: null,
    };
    await installMockDesktopHost(page, {
      runtime_update_status: [
        update,
        update,
        update,
        update,
        { ...update, phase: 'failed', error: 'The archive is damaged.' },
      ],
      backend_runtime_status: {
        kind: 'python_backend',
        label: 'Python backend',
        available: true,
        running: true,
        status: 'ready',
        detail: 'The Python backend runs.',
      },
      backend_config: { base_url: apiBaseUrl, token: devToken },
    });
    await page.goto('/');
    const notice = page.getByTestId('runtime-update-notice');
    await expect(notice).toHaveAttribute('data-phase', 'applying');
    await expect(notice).toContainText('updating the local service');
    await expect(notice).toHaveAttribute('data-phase', 'failed');
    await expect(notice).toContainText('The archive is damaged.');
    await notice.getByRole('button').click();
    await expect(notice).toBeHidden();
  });
});
