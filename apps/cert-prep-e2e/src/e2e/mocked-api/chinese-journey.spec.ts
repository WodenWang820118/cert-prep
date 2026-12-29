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
    await expect(page).toHaveTitle('練習 - Cert Prep');

    await page.getByLabel('名稱').fill(api.project.name);
    await page.getByLabel('說明').fill(api.project.description);
    await page.getByRole('button', { name: '建立專案' }).click();
    await expect(
      page.getByRole('combobox', { name: '專案', exact: true }),
    ).toHaveValue(api.project.id);

    await page.getByRole('link', { name: '教材', exact: true }).click();
    await expect(page).toHaveTitle('教材 - Cert Prep');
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

    await page.getByRole('link', { name: '練習', exact: true }).click();
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('今天要練什麼');
    const [first, second] = api.playableQuestions;
    await page.getByRole('radio', { name: '一份教材' }).check();
    const label = page.locator('label[for="practice-source"]');
    for (const width of [720, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(label).toHaveText('教材');
      const lines = await label.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return new Set([...text.getClientRects()].map(({ top }) => top)).size;
      });
      expect(lines, `lines at ${width} px`).toBe(1);
    }
    await page.getByRole('radio', { name: '全部題目' }).check();
    await page.getByRole('spinbutton', { name: '題數' }).fill('2');
    await page.getByRole('button', { name: '開始練習' }).click();

    await expect(page.getByText('第 1 題，共 2 題')).toBeVisible();
    await expect(heading).toHaveAttribute('lang', 'ja');
    await page
      .getByRole('radio', { name: wrongChoiceForQuestion(first) })
      .check();
    await page.getByRole('button', { name: '送出答案' }).click();
    await expect(page.getByRole('status')).toHaveText('答錯了');
    await expect(page.getByText('您的答案', { exact: true })).toBeVisible();
    await expect(page.getByText('正確答案', { exact: true })).toBeVisible();
    await expect(
      page.getByText(`${api.source.filename}，第 ${first.citation_page} 頁`),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: '第 1 題，答錯了' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '下一題' }).click();

    await expect(heading).toHaveText(second.question);
    await page.getByRole('radio', { name: second.answer }).check();
    await page.getByRole('button', { name: '送出答案' }).click();
    await expect(page.getByRole('status')).toHaveText('答對了');
    const fold = page.getByRole('button', { name: 'AI 撰寫的解說' });
    await expect(page.getByText(second.rationale)).toBeHidden();
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(second.rationale)).toBeVisible();
    await expect(page.getByRole('button', { name: '放棄' })).toHaveCount(0);
    await page.getByRole('button', { name: '看結果' }).click();
    await expect(heading).toHaveText('答對 1 題，共 2 題');

    // None of them is due today.
    const mistakes = page.getByRole('link', { name: '錯題', exact: true });
    await expect(mistakes).toHaveText('錯題');
    await page.getByRole('link', { name: '看錯題' }).click();
    await expect(page).toHaveTitle('錯題 - Cert Prep');
    await expect(heading).toHaveText('今天不用複習，下次是 6月10日');
    await expect(page.getByText('共 1 題錯題')).toBeVisible();
    const mistake = page.locator('app-mistake-detail');
    await expect(mistake.getByRole('heading', { level: 2 })).toHaveText(
      api.question.question,
    );
    await expect(mistake.getByText('隔 1 天')).toBeVisible();
    await expect(mistake.getByText('但答對還不計入')).toBeVisible();
    await expect(mistake.getByText('正確答案')).toHaveCount(0);

    await page.getByRole('button', { name: '直接看答案' }).click();
    await expect(
      mistake.getByRole('radio', { name: `${api.question.answer} 正確答案` }),
    ).toBeVisible();
    await expect(
      mistake.getByRole('radio', {
        name: `${wrongChoiceForQuestion(api.question)} 您的答案`,
      }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '更正標準答案' })).toBeVisible();
    await page.getByRole('button', { name: '請 AI 解說' }).click();
    await expect(mistake.getByText('請看題目裡的這幾個字：')).toBeVisible();
    const [explanation] = api.wrongAnswerExplanations();
    await expect(mistake.getByText(explanation.why_correct)).toBeVisible();
    await expect(
      mistake.getByText(`下次遇到時：${explanation.check_next_time}`),
    ).toBeVisible();

    api.passDays(1);
    await page.getByRole('link', { name: '練習', exact: true }).click();
    await mistakes.click();
    await expect(heading).toHaveText('今天要複習 1 題');
    await expect(
      page.getByRole('link', { name: '錯題，今天要複習 1 題' }),
    ).toHaveText(/^\s*錯題\s*1\s*$/);
    await expect(mistake.getByText('6月10日已到期，今天可以複習')).toBeVisible();
    await page.getByRole('button', { name: '開始複習' }).click();
    await expect(heading).toHaveText(api.question.question);
    await page.getByRole('radio', { name: api.question.answer }).check();
    await page.getByRole('button', { name: '送出答案' }).click();
    await page.getByRole('button', { name: '看結果' }).click();
    await mistakes.click();
    await expect(heading).toHaveText('今天不用複習，下次是 6月13日');
    await expect(mistake.getByText('已答對')).toBeVisible();
    await page.getByRole('link', { name: '練習', exact: true }).click();
    await page.getByRole('button', { name: '開始練習' }).click();
    await expect(heading).toHaveText(first.question);
    await page.getByRole('button', { name: '放棄' }).click();
    await expect(
      page.getByText('放棄後就不能再繼續，已作答的題目會保留。'),
    ).toBeVisible();
    await page.getByRole('button', { name: '保留' }).click();
    await expect(heading).toHaveText(first.question);
    await page.getByRole('button', { name: '放棄' }).click();
    await page.getByRole('button', { name: '放棄練習' }).click();
    await expect(heading).toHaveText('今天要練什麼');
    await expect(page.getByRole('radio', { name: '全部題目' })).toBeFocused();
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

      await page.getByRole('link', { name: '設定' }).click();
      await page
        .getByRole('combobox', { name: '語言 / Language' })
        .selectOption('en');
      await expect(
        page.getByRole('heading', { name: 'Settings', level: 1 }),
      ).toBeVisible();

      await page.reload();
      await page.getByRole('link', { name: 'Practice' }).click();
      await expect(
        page.getByRole('button', { name: 'Create project' }),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });
  });
});
