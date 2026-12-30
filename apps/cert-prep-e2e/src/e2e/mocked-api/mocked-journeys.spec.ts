// Mocked browser regression: user journeys in the Angular app with every API
// call answered by installMockCertPrepApi (no backend, no OCR, no LLM). It
// covers upload queues and ordering, practice, all questions, one source, review,
// and project switching. Real OCR on a packaged app is
// apps/cert-prep-desktop/scripts/acceptance-real.spec.mts.
import { expect, test, type Page } from '@playwright/test';
import type { ManualQuestionGenerationRead } from '@cert-prep/api';
import {
  apiBaseUrl,
  devToken,
  expectedSeenPaths,
  installMockCertPrepApi,
} from '../support/mock-api';
import { minimalPng } from '../support/minimal-image';
import {
  chosenMistake,
  completePracticeQuestions,
  createWorkspaceWithUploadedSource,
  expectWholeSourceOptions,
  expectRandomDrawAvailableCount,
  expectMistakes,
  runMultiPdfBatchUploadScenario,
  runMultiPdfIsolationScenario,
  reviewMistakeUntilItIsCleared,
  seedMockApiConfig,
  reviewWhatIsDueAlone,
  startRandomDraw,
  uploadSourceAndExpectQuestion,
  wrongChoiceForQuestion,
} from '../support/practice-flow';
import {
  createProject,
  gotoRuntimeSettings,
  openCapture,
  openMistakes,
  openPractice,
  openSources,
  selectProject,
} from '../support/app-shell';

test('opens the Capture Workbench from the sources', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);
  await openCapture(page);
  await expect(
    page.getByRole('heading', { name: 'Capture Workbench', exact: true }),
  ).toBeVisible();
});

test('shows a request that runs, and its cancellation, also after the page is loaded again', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  const generations = `/projects/${api.project.id}/sources/${api.source.id}/question-generations`;
  const running = {
    id: 'generation-of-before',
    project_id: api.project.id,
    source_id: api.source.id,
    limit: 50,
    strategy: 'hybrid_reasoning',
    status: 'running',
    phase: 'generating',
    cancellable: true,
    provider: 'mock',
    model: 'mock-model',
    generated_count: 0,
    pages_done: 3,
    pages_total: 12,
    created_at: api.source.created_at,
    updated_at: api.source.updated_at,
  } satisfies ManualQuestionGenerationRead;
  let current: ManualQuestionGenerationRead = running;
  const answer = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(body),
  });
  await page.route((url) => url.pathname.startsWith(generations), async (route) => {
    const { pathname } = new URL(route.request().url());
    // No event comes: the language model is in the middle of an answer.
    if (pathname.endsWith('/events')) return;
    if (route.request().method() === 'OPTIONS') return route.fallback();
    if (route.request().method() === 'DELETE') {
      current = { ...running, status: 'cancel_requested', phase: 'canceling', cancellable: false };
      return route.fulfill(answer(current));
    }
    return route.fulfill(answer({ items: [current] }));
  });

  const status = page.getByTestId('question-generation-status');
  await page.reload();
  await openSources(page);
  await expect(status).toContainText('Preparing questions: 3 of 12 pages done');
  await expect(page.getByTestId('question-generate')).toBeHidden();

  await page.getByTestId('question-cancel').click();
  await expect(status).toContainText('Canceling...');
  await expect(page.getByTestId('question-cancel')).toBeHidden();

  await page.reload();
  await openSources(page);
  await expect(status).toContainText('Canceling...');
});

test('observes manual question generation on the page of the sources', async ({ page }) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await createWorkspaceWithUploadedSource(page, api);
  await expect(page).toHaveURL(/\/sources$/);
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  const generationStart = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      /\/question-generations$/u.test(new URL(request.url()).pathname),
  );
  const generationEvents = page.waitForResponse((response) =>
    /\/question-generations\/[^/]+\/events$/u.test(new URL(response.url()).pathname),
  );
  await page.getByTestId('question-generate').click();
  // The page asks for a reasoning generation of the source it shows.
  const start = await generationStart;
  expect(new URL(start.url()).pathname).toBe(
    `/projects/${api.project.id}/sources/${api.source.id}/question-generations`,
  );
  expect(start.postDataJSON()).toMatchObject({ strategy: 'hybrid_reasoning' });
  // It follows the operation on its named event stream until the operation ends.
  const events = await generationEvents;
  expect(await events.text()).toContain('event: question-generation\n');
  await expect(page.getByTestId('question-generate')).toBeEnabled();
  // The ended generation makes the page read the project's questions again.
  const eventsIndex = requests.findIndex((entry) =>
    /^GET .*\/question-generations\/[^/]+\/events$/u.test(entry),
  );
  await expect
    .poll(() =>
      requests
        .slice(eventsIndex + 1)
        .includes(`GET /projects/${api.project.id}/questions`),
    )
    .toBe(true);
  await expect(page.getByTestId('question-card').filter({ hasText: api.question.question })).toBeVisible();
});

test('practises every playable mocked question and records wrong answers', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await createWorkspaceWithUploadedSource(page, api);
  expect(
    api.uploadedSources().map((source) => source.filename),
  ).toContain(api.source.filename);
  await startRandomDraw(page, api);

  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'random_draw',
    question_count: api.playableQuestions.length,
  });

  await completePracticeQuestions(
    page,
    api,
    api.playableQuestions,
    wrongChoiceForQuestion,
  );
  await expectMistakes(page, api, api.playableQuestions);

  expect(api.seenPaths()).toEqual(expectedSeenPaths(api));
});

test('keeps the practice of one source isolated to the selected PDF source', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await runMultiPdfIsolationScenario(page, api);
  expect(api.practiceSessionPayloads()).toHaveLength(2);
});

test('uploads multiple PDFs in one batch and starts a practice of the selected PDF', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await runMultiPdfBatchUploadScenario(page, api);
  expect(api.practiceSessionPayloads()).toHaveLength(1);
});

test('keeps mixed PDF and image multipart filenames in upload order and the library', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await installUploadCapture(page);
  const pdfSource = api.source;

  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);

  const imageFilename = 'network-diagram.png';
  const binaryPdf = Buffer.from([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0xff, 0xfe, 0x00,
    0x80,
  ]);
  await page.locator('input[aria-label="Source files"]').setInputFiles([
    {
      name: pdfSource.filename,
      mimeType: 'application/pdf',
      buffer: binaryPdf,
    },
    {
      name: imageFilename,
      mimeType: 'image/png',
      buffer: minimalPng(),
    },
  ]);
  await expect(page.getByText('2 files selected')).toBeVisible();
  await page.getByRole('button', { name: 'Upload files' }).click();

  await expect
    .poll(() => api.uploadedSources().map((source) => source.filename))
    .toEqual([pdfSource.filename, imageFilename]);

  const uploadList = page.getByLabel('Selected source file upload status');
  for (const filename of [pdfSource.filename, imageFilename]) {
    await expect(
      uploadList.locator(':scope > div').filter({ hasText: filename }),
    ).toContainText('Uploaded');
  }

  const library = page.getByLabel('Project source library');
  await expect(
    library.locator('option', { hasText: pdfSource.filename }),
  ).toHaveCount(1);
  await expect(
    library.locator('option', { hasText: imageFilename }),
  ).toHaveCount(1);
  const imageSource = api.uploadedSources()[1];
  expect(api.uploadedSources().map((source) => source.source_kind)).toEqual([
    'pdf',
    'image',
  ]);
  expect(imageSource?.filename).toBe(imageFilename);
  await expect
    .poll(async () => (await capturedUploads(page))[1]?.bytes)
    .toEqual(Array.from(minimalPng()));
  await expect(library).toHaveValue(
    imageSource?.id ?? 'missing-image-source',
  );
});

test('keeps a mixed PDF and audio queue interactive and refills the first free slot', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, {});
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  const firstPdfFilename = 'queue-first.pdf';
  const secondPdfFilename = 'queue-second.pdf';
  const audioFilename = 'queue-listening.mp3';
  for (const filename of [firstPdfFilename, secondPdfFilename, audioFilename]) {
    api.holdUpload(filename);
  }

  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);

  const sourceInput = page.locator('input[aria-label="Source files"]');
  await sourceInput.setInputFiles([
    {
      name: firstPdfFilename,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nfirst queued source', 'binary'),
    },
    {
      name: secondPdfFilename,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nsecond queued source', 'binary'),
    },
  ]);
  await page.getByRole('button', { name: 'Upload files' }).click();

  await expect
    .poll(() => api.startedUploads())
    .toEqual([firstPdfFilename, secondPdfFilename]);
  await expect(sourceInput).toBeEnabled();

  await sourceInput.setInputFiles({
    name: audioFilename,
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('ID3\u0004\u0000\u0000mock audio', 'binary'),
  });

  const uploadList = page.getByLabel('Selected source file upload status');
  const uploadRow = (filename: string) =>
    uploadList.locator(':scope > div').filter({ hasText: filename });
  await expect(page.getByText('3 files selected')).toBeVisible();
  await expect(uploadRow(audioFilename)).toContainText('Waiting to upload');
  expect(api.startedUploads()).toEqual([firstPdfFilename, secondPdfFilename]);

  api.releaseUpload(firstPdfFilename);

  await expect
    .poll(() => api.startedUploads())
    .toEqual([firstPdfFilename, secondPdfFilename, audioFilename]);
  await expect(uploadRow(firstPdfFilename)).toContainText('Uploaded');
  await expect(uploadRow(secondPdfFilename)).toContainText('Uploading');

  api.releaseUpload(audioFilename);
  api.releaseUpload(secondPdfFilename);

  for (const filename of [firstPdfFilename, secondPdfFilename, audioFilename]) {
    await expect(uploadRow(filename)).toContainText('Uploaded');
    await expect(
      page
        .getByLabel('Project source library')
        .locator('option', { hasText: filename }),
    ).toHaveCount(1);
  }
});

test('optionally crops selected images before preserving mixed upload order', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await installUploadCapture(page);

  await page.goto('/');
  await createProject(page, api.project);
  await openSources(page);

  await page.getByText('Advanced settings', { exact: true }).click();
  const cropToggle = page.getByRole('switch', {
    name: 'Crop images before upload',
  });
  await expect(cropToggle).not.toBeChecked();
  // The switch reflects its new state on the next render, so click and wait
  // rather than use check(), which reads the state immediately.
  await cropToggle.click();
  await expect(cropToggle).toBeChecked();

  const sourceImageDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('Canvas is unavailable in the browser test.');
    }
    context.fillStyle = '#0b6bcb';
    context.fillRect(0, 0, 4, 2);
    context.fillStyle = '#f59e0b';
    context.fillRect(4, 0, 4, 2);
    context.fillStyle = '#22c55e';
    context.fillRect(0, 2, 4, 2);
    context.fillStyle = '#9333ea';
    context.fillRect(4, 2, 4, 2);
    return canvas.toDataURL('image/png');
  });
  const sourceImage = Buffer.from(
    sourceImageDataUrl.split(',')[1] ?? '',
    'base64',
  );
  const pdf = Buffer.from('%PDF-1.7\nsource', 'binary');

  await page.locator('input[aria-label="Source files"]').setInputFiles([
    {
      name: 'guide.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    },
    {
      name: 'network-diagram.png',
      mimeType: 'image/png',
      buffer: sourceImage,
    },
  ]);

  const dialog = page.getByRole('dialog', { name: /Crop image/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Image 1 of 1')).toBeVisible();
  await expect(dialog.getByLabel('Crop width')).toHaveValue('8');
  await expect(dialog.getByLabel('Crop height')).toHaveValue('4');

  await dialog.getByLabel('Crop left').fill('2');
  await dialog.getByLabel('Crop top').fill('1');
  await dialog.getByLabel('Crop width').fill('4');
  await dialog.getByLabel('Crop height').fill('2');
  await dialog.getByRole('button', { name: 'Apply crop' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText('2 files selected')).toBeVisible();
  await page.getByRole('button', { name: 'Upload files' }).click();

  await expect
    .poll(() => api.uploadedSourceFiles().map((file) => file.filename))
    .toEqual(['guide.pdf', 'network-diagram-cropped.png']);
  await expect
    .poll(async () =>
      (await capturedUploads(page)).map((file) => file.filename),
    )
    .toEqual(['guide.pdf', 'network-diagram-cropped.png']);
  await expect
    .poll(async () => (await capturedUploads(page))[1]?.bytes.length ?? 0)
    .toBeGreaterThan(24);
  const croppedImage = (await capturedUploads(page))[1];
  expect(croppedImage?.contentType).toBe('image/png');
  const croppedImageBytes = Buffer.from(croppedImage?.bytes ?? []);
  expect(pngDimensions(croppedImageBytes)).toEqual({
    width: 4,
    height: 2,
  });
  const cornerPixels = await page.evaluate(
    async (imageDataUrl) => {
      const response = await fetch(imageDataUrl);
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (context === null) {
        throw new Error('Canvas is unavailable while checking cropped pixels.');
      }
      context.drawImage(bitmap, 0, 0);
      const topLeft = Array.from(context.getImageData(0, 0, 1, 1).data);
      const topRight = Array.from(
        context.getImageData(bitmap.width - 1, 0, 1, 1).data,
      );
      const bottomLeft = Array.from(
        context.getImageData(0, bitmap.height - 1, 1, 1).data,
      );
      const bottomRight = Array.from(
        context.getImageData(bitmap.width - 1, bitmap.height - 1, 1, 1).data,
      );
      bitmap.close();
      return { bottomLeft, bottomRight, topLeft, topRight };
    },
    `data:image/png;base64,${croppedImageBytes.toString('base64')}`,
  );
  expect(cornerPixels.topLeft.slice(0, 3)).toEqual([11, 107, 203]);
  expect(cornerPixels.topRight.slice(0, 3)).toEqual([245, 158, 11]);
  expect(cornerPixels.bottomLeft.slice(0, 3)).toEqual([34, 197, 94]);
  expect(cornerPixels.bottomRight.slice(0, 3)).toEqual([147, 51, 234]);
});

test('reviews a mistake until right answers on three days clear it', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await createWorkspaceWithUploadedSource(page, api);
  await startRandomDraw(page, api, 1);
  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'random_draw',
    question_count: 1,
  });
  await completePracticeQuestions(
    page,
    api,
    [api.question],
    wrongChoiceForQuestion,
  );
  await expectMistakes(page, api, [api.question]);
  await reviewMistakeUntilItIsCleared(page, api);
  expect(api.wrongAnswers()).toHaveLength(0);
});

test('reviews the mistakes that are due today, and no others', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await createWorkspaceWithUploadedSource(page, api);
  await startRandomDraw(page, api, 2);
  await reviewWhatIsDueAlone(page, api);
});

test('clears source question practice and review state when switching projects', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await createWorkspaceWithUploadedSource(page, api);
  await createProject(page, api.secondaryProject);
  await uploadSourceAndExpectQuestion(page, api, {
    source: api.secondarySource,
    question: api.secondaryQuestion,
  });

  await selectProject(page, api.project);
  await expect(
    page
      .locator('.workbench-file-name')
      .getByText(api.source.filename, { exact: true }),
  ).toBeVisible();
  await startRandomDraw(page, api, 1);
  await completePracticeQuestions(page, api, [api.question], wrongChoiceForQuestion);
  await openMistakes(page);
  await expect(chosenMistake(page)).toHaveText(api.question.question);

  const requestMarker = api.markRequestLog();
  await selectProject(page, api.secondaryProject);
  await expect(
    page.getByText('There are no mistakes.'),
  ).toBeVisible();
  await expect(page.getByText(api.question.question)).toBeHidden();

  await openSources(page);
  await expect(
    page
      .locator('.workbench-file-name')
      .getByText(api.secondarySource.filename, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(api.secondaryQuestion.question)).toBeVisible();
  await expect(page.getByText(api.source.filename)).toBeHidden();
  await expect(page.getByText(api.question.question)).toBeHidden();

  await openPractice(page);
  await expectRandomDrawAvailableCount(
    page,
    api.secondaryPlayableQuestions.length,
  );
  await page.getByRole('spinbutton', { name: 'Number of questions' }).fill('1');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect
    .poll(() => api.practiceSessionPayload(api.secondaryProject.id))
    .toMatchObject({ mode: 'random_draw', question_count: 1 });

  const pathsAfterSwitch = api.requestLogSince(requestMarker);
  expect(pathsAfterSwitch).toEqual(
    expect.arrayContaining([
      `GET /projects/${api.secondaryProject.id}/sources`,
      `GET /projects/${api.secondaryProject.id}/questions`,
      `GET /projects/${api.secondaryProject.id}/wrong-answers`,
      `POST /projects/${api.secondaryProject.id}/practice-sessions`,
    ]),
  );
  expect(
    pathsAfterSwitch.filter((path) =>
      path.includes(`/projects/${api.project.id}/`),
    ),
  ).toEqual([]);
});

test('excludes incomplete questions from a practice of all questions and of one source', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  expect(api.incompleteQuestions.length).toBeGreaterThan(0);

  await createWorkspaceWithUploadedSource(page, api);

  await openPractice(page);
  await expectRandomDrawAvailableCount(page, api.playableQuestions.length);
  await page.getByRole('spinbutton', { name: 'Number of questions' }).fill('100');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect.poll(() => api.practiceSessionPayload()).not.toBeNull();
  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'random_draw',
    question_count: api.playableQuestions.length,
  });

  // One practice at a time: this one ends before the next can start.
  await completePracticeQuestions(
    page,
    api,
    api.playableQuestions,
    (question) => question.answer,
  );
  await expectWholeSourceOptions(page, api);
  await page
    .getByRole('combobox', { name: 'Source', exact: true })
    .selectOption(api.wholeSource.id);
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect
    .poll(() => api.practiceSessionPayload())
    .toMatchObject({ mode: 'full_source' });
  expect(api.practiceSessionPayload()).toMatchObject({
    mode: 'full_source',
    source_id: api.wholeSource.id,
    question_count: api.playableQuestionsForSource(api.wholeSource.id)
      .length,
  });
});

test('opens the settings before project creation', async ({ page }) => {
  await installMockCertPrepApi(page);
  await seedMockApiConfig(page, apiBaseUrl, devToken);

  await gotoRuntimeSettings(page);

  await expect(
    page.getByRole('heading', { name: 'Manage runtime' }),
  ).toBeVisible();
  await expect(page.getByText('Python backend')).toBeVisible();
  await expect(page.getByTestId('project-create-form')).toBeHidden();
});

test('the settings display verified computing device and adapter option', async ({
  page,
}) => {
  await installMockCertPrepApi(page, {
    device: {
      server: 'owned',
      requested: {
        target: 'dedicated_gpu',
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
      },
      verification: 'verified',
      observed: {
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
        offloaded_layers: 32,
        total_layers: 32,
      },
      corrective_restarts: 0,
    },
    devicePreference: {
      mode: 'adapter',
      adapter_key: 'nv4090',
      adapter_name: 'NVIDIA GeForce RTX 4090',
      status: 'active',
      choices: [
        {
          adapter_key: 'nv4090',
          name: 'NVIDIA GeForce RTX 4090',
          classification: 'dedicated',
          backend: 'cuda',
          selectable: true,
        },
      ],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);

  await page.getByRole('tab', { name: 'Computing device' }).click();

  await expect(
    page.getByText('In use: NVIDIA GeForce RTX 4090'),
  ).toBeVisible();
  await expect(page.getByText('Dedicated graphics card')).toBeVisible();
  await expect(page.getByText('CUDA')).toBeVisible();
  const checkedRadio = page.locator('input[type="radio"]:checked');
  await expect(checkedRadio).toHaveValue('nv4090');
});

test('the settings display mismatch device status line', async ({
  page,
}) => {
  await installMockCertPrepApi(page, {
    device: {
      server: 'owned',
      requested: {
        target: 'dedicated_gpu',
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 3060',
      },
      verification: 'mismatch',
      observed: {
        backend: 'cpu',
        adapter_name: null,
        offloaded_layers: 0,
        total_layers: 32,
      },
      corrective_restarts: 1,
    },
    devicePreference: {
      mode: 'adapter',
      adapter_key: 'nv3060',
      adapter_name: 'NVIDIA GeForce RTX 3060',
      status: 'active',
      choices: [
        {
          adapter_key: 'nv3060',
          name: 'NVIDIA GeForce RTX 3060',
          classification: 'dedicated',
          backend: 'cuda',
          selectable: true,
        },
      ],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);

  await page.getByRole('tab', { name: 'Computing device' }).click();

  await expect(
    page.getByText('Planned NVIDIA GeForce RTX 3060, actually using CPU'),
  ).toBeVisible();
});

test('the settings display external Ollama guidance note and status', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, {
    device: {
      server: 'external',
      requested: null,
      verification: 'not_observable',
      observed: null,
      corrective_restarts: 0,
    },
    devicePreference: {
      mode: 'auto',
      adapter_key: null,
      adapter_name: null,
      status: 'external_server',
      choices: [],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);

  await page.getByRole('tab', { name: 'Computing device' }).click();

  await expect(
    page.getByText(
      'Ollama already runs outside Cert Prep (for example from the system tray). Cert Prep does not change it and cannot tell which device it uses.',
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      'To let Cert Prep choose the device, quit Ollama from the system tray, then press “Refresh all”.',
    ),
  ).toBeVisible();
  await expect(
    page.getByText('The choice is saved and applies when Cert Prep starts Ollama itself'),
  ).toBeVisible();
  await page.locator('input[value="cpu"]').check();
  await expect
    .poll(() => api.devicePreferenceUpdates())
    .toEqual([{ mode: 'cpu' }]);
  await expect(page.locator('input[value="cpu"]')).toBeChecked();
  await expect(page.getByRole('tabpanel').getByRole('note')).toContainText('Ollama already runs outside Cert Prep');
  await expect(
    page.getByText('The choice is saved and applies when Cert Prep starts Ollama itself'),
  ).toBeVisible();
});

test('choosing CPU follows a pending switch until it settles without manual refresh', async ({
  page,
}) => {
  await page.clock.install();
  const api = await installMockCertPrepApi(page, {
    pendingDeviceSwitch: true,
    device: {
      server: 'owned',
      requested: {
        target: 'dedicated_gpu',
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
      },
      verification: 'verified',
      observed: {
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
        offloaded_layers: 32,
        total_layers: 32,
      },
      corrective_restarts: 0,
    },
    devicePreference: {
      mode: 'adapter',
      adapter_key: 'nv4090',
      adapter_name: 'NVIDIA GeForce RTX 4090',
      status: 'active',
      choices: [
        {
          adapter_key: 'nv4090',
          name: 'NVIDIA GeForce RTX 4090',
          classification: 'dedicated',
          backend: 'cuda',
          selectable: true,
        },
      ],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);

  await page.getByRole('tab', { name: 'Computing device' }).click();

  await expect(
    page.getByText('In use: NVIDIA GeForce RTX 4090'),
  ).toBeVisible();

  const marker = api.markRequestLog();
  await page.locator('input[value="cpu"]').check();

  await expect
    .poll(() => api.devicePreferenceUpdates())
    .toEqual([{ mode: 'cpu' }]);

  await expect(page.getByText('Switches after the current work is finished')).toBeVisible();
  await expect
    .poll(() => api.requestLogSince(marker))
    .toContain('GET /llm/device-preference');
  api.settleDeviceSwitch();
  // Advance only the polling clock; browser network and rendering still settle normally.
  await page.clock.fastForward(5000);
  await expect(page.getByText('In use: CPU')).toBeVisible();
  await expect(page.getByText('Switches after the current work is finished')).toBeHidden();
  await expect(page.locator('input[value="cpu"]')).toBeChecked();
});

test('one Refresh all replaces external server guidance with owned server status', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, {
    device: {
      server: 'external',
      requested: null,
      verification: 'not_observable',
      observed: null,
      corrective_restarts: 0,
    },
    devicePreference: {
      mode: 'auto',
      adapter_key: null,
      adapter_name: null,
      status: 'external_server',
      choices: [],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);
  await page.getByRole('tab', { name: 'Computing device' }).click();
  await expect(page.getByRole('tabpanel').getByRole('note')).toContainText('Ollama already runs outside Cert Prep');
  api.setDeviceState(
    {
      server: 'owned',
      requested: { target: 'cpu', backend: 'cpu', adapter_name: null },
      verification: 'verified',
      observed: {
        backend: 'cpu',
        adapter_name: null,
        offloaded_layers: 0,
        total_layers: 16,
      },
      corrective_restarts: 0,
    },
    {
      mode: 'cpu',
      adapter_key: null,
      adapter_name: null,
      status: 'active',
      choices: [],
    },
  );
  const marker = api.markRequestLog();
  await page.getByRole('button', { name: 'Refresh all' }).click();
  await expect(page.getByText('In use: CPU')).toBeVisible();
  await expect(page.getByRole('tabpanel').getByRole('note')).toBeHidden();
  expect(
    api
      .requestLogSince(marker)
      .filter((request) => request === 'GET /llm/device-preference'),
  ).toHaveLength(1);
});

test('the settings display missing adapter as disabled selected option with note', async ({
  page,
}) => {
  const api = await installMockCertPrepApi(page, {
    device: {
      server: 'owned',
      requested: {
        target: 'dedicated_gpu',
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
      },
      verification: 'verified',
      observed: {
        backend: 'cuda',
        adapter_name: 'NVIDIA GeForce RTX 4090',
        offloaded_layers: 32,
        total_layers: 32,
      },
      corrective_restarts: 0,
    },
    devicePreference: {
      mode: 'adapter',
      adapter_key: 'missing-gpu-key',
      adapter_name: 'NVIDIA GeForce RTX 3080',
      status: 'adapter_missing',
      choices: [
        {
          adapter_key: 'nv4090',
          name: 'NVIDIA GeForce RTX 4090',
          classification: 'dedicated',
          backend: 'cuda',
          selectable: true,
        },
      ],
    },
  });
  await seedMockApiConfig(page, apiBaseUrl, devToken);
  await gotoRuntimeSettings(page);

  const tab = page.getByRole('tab', { name: 'Computing device' });
  await expect(tab).toBeVisible();
  await tab.click();

  const missingRadio = page.locator('input[value="missing-gpu-key"]');
  await expect(missingRadio).toBeVisible();
  await expect(missingRadio).toBeChecked();
  await expect(missingRadio).toBeDisabled();
  await expect(page.getByText('NVIDIA GeForce RTX 3080')).toBeVisible();
  await expect(page.getByText('This graphics card is not found at the moment')).toBeVisible();
  await expect(
    page.getByText('The chosen graphics card is not found; using the automatic choice'),
  ).toBeVisible();

  // Choosing another option works; after saving the missing option disappears
  await page.locator('input[value="auto"]').check();
  await expect
    .poll(() => api.devicePreferenceUpdates())
    .toEqual([{ mode: 'auto' }]);
  await expect(missingRadio).toBeHidden();
});

function pngDimensions(bytes: Buffer): { width: number; height: number } {
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(pngSignature)) {
    throw new Error('Expected cropped upload bytes to contain a PNG image.');
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

interface CapturedUpload {
  readonly filename: string;
  readonly contentType: string;
  bytes: number[];
}

async function installUploadCapture(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const captured: CapturedUpload[] = [];
    (
      window as unknown as { __certPrepCapturedUploads: CapturedUpload[] }
    ).__certPrepCapturedUploads = captured;
    const originalAppend = FormData.prototype.append;
    // Same overloads as FormData.append in the DOM lib. `.call` on the
    // overloaded method only sees the Blob signature, so forward with apply.
    const append: {
      (this: FormData, name: string, value: string | Blob): void;
      (this: FormData, name: string, value: string): void;
      (this: FormData, name: string, blobValue: Blob, filename?: string): void;
    } = function (
      this: FormData,
      name: string,
      value: string | Blob,
      filename?: string,
    ): void {
      if (name === 'file' && value instanceof Blob) {
        const capture: CapturedUpload = {
          filename: filename ?? (value instanceof File ? value.name : 'blob'),
          contentType: value.type,
          bytes: [],
        };
        captured.push(capture);
        const reader = new FileReader();
        reader.addEventListener('load', () => {
          if (reader.result instanceof ArrayBuffer) {
            capture.bytes = Array.from(new Uint8Array(reader.result));
          }
        });
        reader.readAsArrayBuffer(value);
      }
      if (filename === undefined) {
        Reflect.apply(originalAppend, this, [name, value]);
      } else {
        Reflect.apply(originalAppend, this, [name, value, filename]);
      }
    };
    FormData.prototype.append = append;
  });
}

async function capturedUploads(page: Page): Promise<CapturedUpload[]> {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __certPrepCapturedUploads?: CapturedUpload[];
        }
      ).__certPrepCapturedUploads ?? [],
  );
}
