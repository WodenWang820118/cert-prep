// Full-page screenshots of the route-mocked practice journey. Nx runs this
// file only through cert-prep-e2e:screenshots-mocked-journey. The default
// Playwright config ignores it, so e2e-mocked-api, pnpm ci:local, and ci.yml
// do not.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { workspaceRoot } from '@nx/devkit';
import { expect, test } from '@playwright/test';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
} from '../support/mock-api';
import {
  completePracticeQuestions,
  createWorkspaceWithUploadedSource,
  expectWrongAnswerRetry,
  seedMockApiConfig,
  startRandomDraw,
  wrongChoiceForQuestion,
} from '../support/practice-flow';

test('captures the route-mocked practice journey for UI regression only', async ({
  page,
}, testInfo) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  // Nx runs Playwright from the workspace root, so a cwd-relative '../..'
  // escaped the checkout and wrote to the drive root.
  const screenshotDirectory = resolve(
    workspaceRoot,
    'output/playwright/cert-prep/e2e-route-mocked-cycle',
    testInfo.project.name,
  );
  await mkdir(screenshotDirectory, { recursive: true });

  await createWorkspaceWithUploadedSource(page, api);
  expect(api.uploadedSources().map((source) => source.filename)).toContain(
    api.source.filename,
  );
  await page.screenshot({
    path: resolve(screenshotDirectory, '01-uploaded-pdf-ready.png'),
    fullPage: true,
  });

  await startRandomDraw(page, api, 1);
  await page.screenshot({
    path: resolve(screenshotDirectory, '02-mocked-practice-session.png'),
    fullPage: true,
  });

  await completePracticeQuestions(
    page,
    api,
    [api.question],
    wrongChoiceForQuestion,
  );
  await expectWrongAnswerRetry(page, api, [api.question]);
  await page.screenshot({
    path: resolve(screenshotDirectory, '03-wrong-answer-retry.png'),
    fullPage: true,
  });
});
