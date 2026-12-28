// The learner's main journey with the app in Traditional Chinese: the mocked
// API answers as in mocked-journeys.spec.ts, and every control is found by its
// Chinese name.
import { expect, test } from '@playwright/test';
import {
  apiBaseUrl,
  devToken,
  installMockCertPrepApi,
} from '../support/mock-api';
import {
  seedMockApiConfig,
  wrongChoiceForQuestion,
} from '../support/practice-flow';

test.describe('in Traditional Chinese', () => {
  test('creates a project, adds a source, practises a question and finds it among the mistakes', async ({
    page,
  }) => {
    const api = await installMockCertPrepApi(page);
    await seedMockApiConfig(page, apiBaseUrl, devToken, 'zh-Hant');
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page).toHaveTitle('題目 - Cert Prep');

    await page.getByRole('button', { name: '建立專案' }).click();
    await page.getByLabel('名稱').fill(api.project.name);
    await page.getByLabel('說明').fill(api.project.description);
    await page.getByRole('button', { name: '建立專案' }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(api.project.name) }),
    ).toBeVisible();

    await page.getByLabel('教材檔案', { exact: true }).setInputFiles({
      name: api.source.filename,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n% mocked text pdf\n'),
    });
    await page.getByRole('button', { name: '上傳檔案' }).click();
    await expect(
      page.getByRole('heading', { name: '可以查看了' }),
    ).toBeVisible();
    const card = page
      .getByTestId('question-card')
      .filter({ hasText: api.question.question });
    await expect(card).toBeVisible();
    await expect(
      card.getByRole('heading', { name: api.question.question }),
    ).toHaveAttribute('lang', 'ja');

    await page.getByRole('link', { name: '隨機抽題' }).click();
    await expect(page).toHaveTitle('隨機抽題 - Cert Prep');
    await page.getByRole('spinbutton', { name: '抽幾題' }).fill('1');
    await page.getByRole('button', { name: '開始隨機抽題' }).click();
    await page
      .getByRole('radio', { name: wrongChoiceForQuestion(api.question) })
      .check();
    await page.getByRole('button', { name: '送出答案' }).click();
    await expect(page.getByText('上一題：答錯了')).toBeVisible();

    await page.getByRole('link', { name: '錯題重練' }).click();
    const mistake = page
      .getByRole('article')
      .filter({ hasText: api.question.question });
    await expect(mistake.getByLabel('您的答案')).toContainText(
      wrongChoiceForQuestion(api.question),
    );
    await expect(mistake.getByLabel('正確答案')).toContainText(
      api.question.answer,
    );
  });

  test.describe('on a system in Traditional Chinese', () => {
    test.use({ locale: 'zh-TW' });

    test('starts in Chinese and keeps English once it is chosen', async ({
      page,
    }) => {
      await installMockCertPrepApi(page);
      await page.addInitScript(
        ([apiBaseUrlValue, token]) => {
          localStorage.setItem('certPrepApiBaseUrl', apiBaseUrlValue);
          localStorage.setItem('certPrepApiToken', token);
        },
        [apiBaseUrl, devToken],
      );
      await page.goto('/');
      await expect(
        page.getByRole('button', { name: '建立專案' }),
      ).toBeVisible();

      await page
        .getByRole('combobox', { name: '語言 / Language' })
        .selectOption('en');
      await expect(
        page.getByRole('button', { name: 'Create project' }),
      ).toBeVisible();

      await page.reload();
      await expect(
        page.getByRole('button', { name: 'Create project' }),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });
  });
});
