import type { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { appProject, secondAppProject } from '../../../core/testing';
import { SourceProcessingStore } from '../../data';
import {
  endedOperation,
  operation,
  source,
} from '../../testing/source-import.fixtures';
import {
  file,
  OPERATIONS,
  SourceImportPage,
  SOURCES,
} from '../../testing/source-import.page';

describe('The import panel uploads files', () => {
  let page: SourceImportPage;

  beforeEach(() => {
    page = new SourceImportPage();
  });

  function filename(request: TestRequest): string {
    return ((request.request.body as FormData).get('file') as File).name;
  }

  function operationId(request: TestRequest): string {
    return request.request.headers.get('X-Cert-Prep-Operation-Id') ?? '';
  }

  function operationPath(request: TestRequest): string {
    return `${OPERATIONS}/${operationId(request)}`;
  }

  async function accept(request: TestRequest, id: string): Promise<void> {
    await page.reply(request, source(id));
    await page.answerSource(source(id));
  }

  it('sends each file with its language and an operation of its own', async () => {
    await page.open();
    await page.selectLanguage('zh-Hant');

    await page.chooseAndUpload('one.pdf', 'two.pdf');

    const [one, two] = page.uploads();
    expect([one, two].map(filename)).toEqual(['one.pdf', 'two.pdf']);
    expect((one.request.body as FormData).get('language_hint')).toBe('zh-Hant');
    expect((one.request.body as FormData).get('allow_same_file')).toBeNull();
    expect(operationId(one)).not.toBe('');
    expect(operationId(two)).not.toBe(operationId(one));
  });

  it('takes Japanese for the language as long as none is chosen', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf');

    const form = page.uploads()[0].request.body as FormData;
    expect(form.get('language_hint')).toBe('ja');
  });

  it('sends two files at a time, and the next one into the first free place', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf', 'two.pdf', 'three.pdf', 'four.pdf');

    expect(page.uploads().map(filename)).toEqual(['one.pdf', 'two.pdf']);
    expect(page.files()).toEqual([
      'one.pdf | Uploading',
      'two.pdf | Uploading',
      'three.pdf | Waiting to upload',
      'four.pdf | Waiting to upload',
    ]);
    expect(page.button('Upload files')?.disabled).toBe(true);

    await accept(page.uploads()[1], 'two');

    expect(page.uploads().map(filename)).toEqual(['one.pdf', 'three.pdf']);
    expect(page.files()[1]).toBe('two.pdf | Uploaded');
  });

  it('makes the last accepted file the active source', async () => {
    await page.open(source('known'));
    await page.chooseAndUpload('one.pdf', 'two.pdf');
    const [one, two] = page.uploads();

    await accept(two, 'two');
    expect(page.activeSource()).toBe('two');
    await accept(one, 'one');

    expect(page.activeSource()).toBe('one');
    expect(page.sources()).toEqual(['one.pdf', 'two.pdf', 'known.pdf']);
    expect(page.commandError()).toBeNull();
  });

  it('leaves out files it cannot read and names them in the language on screen', async () => {
    await page.open();

    await page.choose(
      file('notes.txt', 'text/plain'),
      file('listening.M4A', ''),
      file('', 'text/plain'),
    );

    expect(page.files()).toEqual(['listening.M4A | Waiting to upload']);
    expect(page.fileLabel()).toBe('listening.M4A');
    expect(page.commandError()).toBe(
      'Unsupported source files were skipped: notes.txt, (unnamed file). Supported formats: PDF, PNG, JPEG, WebP, MP3, WAV, and M4A.',
    );

    await page.speak('zh-Hant');

    expect(page.commandError()).toBe(
      '略過 2 個不支援的檔案：notes.txt, （沒有檔名）。支援的格式有 PDF、PNG、JPEG、WebP、MP3、WAV 與 M4A。',
    );
    expect(page.files()).toEqual(['listening.M4A | 等待上傳']);
  });

  it('puts a new choice in the place of the one before', async () => {
    await page.open(source('latest'), source('known'));
    await page.selectSource('known');
    expect(page.fileLabel()).toBe('known.pdf');

    await page.choose(file('one.pdf'), file('two.pdf'));
    expect(page.fileLabel()).toBe('2 files selected');
    expect(page.activeSource()).toBe('latest');

    await page.choose(file('three.pdf'));
    expect(page.files()).toEqual(['three.pdf | Waiting to upload']);
    expect(page.uploads()).toEqual([]);
  });

  it('adds a choice to the uploads that go on, and sends it without being asked', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf');

    await page.choose(file('two.pdf'), file('three.pdf'));

    expect(page.uploads().map(filename)).toEqual(['one.pdf', 'two.pdf']);
    expect(page.files()).toEqual([
      'one.pdf | Uploading',
      'two.pdf | Uploading',
      'three.pdf | Waiting to upload',
    ]);
  });

  it('keeps the accepted files when another fails, and sends that one again', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf', 'two.pdf');
    const [one, two] = page.uploads();

    await page.refuse(one, 400, { message: 'This file is damaged.' });
    await accept(two, 'two');

    expect(page.files()).toEqual([
      'one.pdf | This file is damaged. | Upload failed',
      'two.pdf | Uploaded',
    ]);
    expect(page.commandError()).toBe('1 source file failed to upload.');

    await page.press('Retry', page.row('one.pdf'));

    const [again] = page.uploads();
    expect(filename(again)).toBe('one.pdf');
    expect(operationId(again)).not.toBe(operationId(one));
    await accept(again, 'one');
    expect(page.files()[0]).toBe('one.pdf | Uploaded');
    expect(page.commandError()).toBeNull();
  });

  it.each([
    [
      { code: 'source_password_protected', message: 'This PDF is protected with a password.' },
      'This PDF is protected with a password.',
      '這份 PDF 有密碼保護。請另存一份沒有密碼的檔案，再加入那一份。',
    ],
    [
      {
        code: 'source_too_large',
        message: 'This file is too large. The limit is 20 MB.',
        details: { limit_mb: 20 },
      },
      'This file is too large. The limit is 20 MB.',
      '這個檔案太大，上限是 20 MB。請分成較小的檔案再加入。',
    ],
  ])('says why a file was refused and what to do: $code', async (refusal, english, chinese) => {
    await page.open();
    await page.chooseAndUpload('one.pdf');
    await page.refuse(page.uploads()[0], 422, refusal);
    expect(page.files()).toEqual([`one.pdf | ${english} | Upload failed`]);

    await page.speak('zh-Hant');
    expect(page.files()).toEqual([`one.pdf | ${chinese} | 上傳失敗`]);
  });

  describe('that the project has already', () => {
    const refusal = {
      code: 'source_already_added',
      message: 'This file is already in the project as "lamps.pdf".',
      details: { source_id: 'lamps', filename: 'lamps.pdf' },
    };

    beforeEach(async () => {
      await page.open(source('latest'), source('lamps'));
      await page.chooseAndUpload('copy.pdf');
      await page.refuse(page.uploads()[0], 409, refusal);
    });

    it('names the source that has the same content, and adds nothing', async () => {
      expect(page.files()).toEqual([
        'copy.pdf | This file is already in the project as “lamps.pdf”. | Not added',
      ]);
      expect(page.commandError()).toBeNull();
      expect(page.sources()).toEqual(['latest.pdf', 'lamps.pdf']);
      expect(page.button('Upload files')?.disabled).toBe(true);
      expect(page.button('Retry', page.row('copy.pdf'))).toBeUndefined();

      await page.speak('zh-Hant');
      expect(page.files()).toEqual([
        'copy.pdf | 專案裡已經有這個檔案：lamps.pdf。 | 沒有加入',
      ]);
      expect(page.button('查看這份教材')).toBeDefined();
      expect(page.button('仍要加入')).toBeDefined();
    });

    it('goes to that source', async () => {
      await page.press('Show that source');
      expect(page.activeSource()).toBe('lamps');
    });

    it('adds the file all the same', async () => {
      await page.press('Add anyway');

      const [again] = page.uploads();
      expect((again.request.body as FormData).get('allow_same_file')).toBe('true');
      expect(page.files()).toEqual(['copy.pdf | Uploading']);
      await accept(again, 'copy');
      expect(page.files()).toEqual(['copy.pdf | Uploaded']);
      expect(page.activeSource()).toBe('copy');
    });
  });

  it('sends a file that is asked for while the uploads before it are closed', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf', 'two.pdf');
    const [one, two] = page.uploads();
    await page.refuse(one, 400, { message: 'This file is damaged.' });

    // The last upload has its answer, and nothing has been drawn since.
    two.flush(source('two'));
    await Promise.resolve().then(() => undefined);
    page.button('Retry', page.row('one.pdf'))?.click();
    await page.settle();

    expect(page.uploads().map(filename)).toEqual(['one.pdf']);
    expect(page.files()).toEqual(['one.pdf | Uploading', 'two.pdf | Uploaded']);
  });

  it('sends every failed file again with the button for all', async () => {
    await page.open();
    await page.chooseAndUpload('one.pdf', 'two.pdf');
    for (const request of page.uploads()) {
      await page.refuse(request, 400, { code: 'source_retry_conflict' });
    }
    expect(page.commandError()).toBe('2 source files failed to upload.');

    await page.speak('zh-Hant');
    expect(page.commandError()).toBe('有 2 個教材檔案上傳失敗。');
    expect(page.files()[0]).toBe(
      'one.pdf | 這份教材已經有一項進行中的作業。 | 上傳失敗',
    );

    await page.press('上傳檔案');
    expect(page.uploads().map(filename)).toEqual(['one.pdf', 'two.pdf']);
  });

  describe('when the answer to an upload is lost', () => {
    let upload: TestRequest;

    beforeEach(async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf', 'two.pdf', 'three.pdf');
      upload = page.uploads()[0];
      await page.refuse(upload);
    });

    it('asks what became of it instead of sending the file twice', async () => {
      expect(page.files()[0]).toBe('one.pdf | Uploading');
      expect(page.uploads().map(filename)).toEqual(['two.pdf']);

      await page.answer(
        'GET',
        operationPath(upload),
        operation({ id: operationId(upload), source_id: 'one' }),
      );
      await page.answerSource(source('one', { status: 'processing' }));

      expect(page.files()[0]).toBe('one.pdf | Uploaded');
      expect(page.activeSource()).toBe('one');
      expect(page.openStreams()).toEqual([`${operationPath(upload)}/events`]);
      expect(page.uploads().map(filename)).toEqual(['two.pdf', 'three.pdf']);
    });

    it('waits for the source while the service still receives the file', async () => {
      const id = operationId(upload);
      await page.answer(
        'GET',
        operationPath(upload),
        operation({ id, status: 'queued', phase: 'uploading' }),
      );
      expect(page.openStreams()).toEqual([`${operationPath(upload)}/events`]);
      expect(page.files()[0]).toBe('one.pdf | Uploading');

      await page.send({
        operation: operation({ id, source_id: 'one' }),
        source: source('one', { status: 'processing' }),
      });

      expect(page.files()[0]).toBe('one.pdf | Uploaded');
      expect(page.activeSource()).toBe('one');
    });

    it('says why the service could not take it', async () => {
      await page.answer(
        'GET',
        operationPath(upload),
        endedOperation('failed', {
          id: operationId(upload),
          error: 'The disk is full.',
        }),
      );
      expect(page.files()[0]).toBe(
        'one.pdf | The disk is full. | Upload failed',
      );
    });

    it('has words of its own for a failure without a reason', async () => {
      await page.answer(
        'GET',
        operationPath(upload),
        endedOperation('failed', { id: operationId(upload) }),
      );
      expect(page.files()[0]).toBe(
        'one.pdf | The source operation failed. | Upload failed',
      );
    });

    it('does not believe an answer about other work', async () => {
      await page.answer(
        'GET',
        operationPath(upload),
        operation({ id: 'operation-of-others', source_id: 'one' }),
      );
      expect(page.files()[0]).toContain('Needs retry');
    });

    it('frees the place while the state stays unknown, and asks again on Retry', async () => {
      await page.refuse(page.request('GET', operationPath(upload)));

      expect(page.files()[0]).toBe(
        'one.pdf | Upload status is unavailable. Retry status check. | Needs retry',
      );
      expect(page.uploads().map(filename)).toEqual(['two.pdf', 'three.pdf']);
      await page.speak('zh-Hant');
      expect(page.files()[0]).toBe(
        'one.pdf | 無法確認上傳狀態，請重試。 | 需要重試',
      );
      await page.speak('en');

      await page.press('Retry', page.row('one.pdf'));
      // Both places are taken, so the question waits like an upload.
      expect(page.waiting('GET', operationPath(upload))).toEqual([]);
      await accept(page.uploads()[0], 'two');

      await page.answer(
        'GET',
        operationPath(upload),
        endedOperation('succeeded', {
          id: operationId(upload),
          source_id: 'one',
        }),
      );
      await page.answerSource(source('one'));
      expect(page.files()[0]).toBe('one.pdf | Uploaded');
      expect(page.uploads().map(filename)).toEqual(['three.pdf']);
    });

    it('adds a choice, and does not replace the file whose state is unknown', async () => {
      await page.refuse(page.request('GET', operationPath(upload)));
      await accept(page.uploads()[0], 'two');
      await accept(page.uploads()[0], 'three');

      await page.choose(file('four.pdf'));

      expect(page.files()).toHaveLength(4);
      expect(page.uploads().map(filename)).toEqual(['four.pdf']);
    });
  });

  describe('when the learner cancels', () => {
    it('leaves out a file that still waits', async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf', 'two.pdf', 'three.pdf');

      await page.press('Cancel', page.row('three.pdf'));
      await accept(page.uploads()[0], 'one');

      expect(page.files()[2]).toBe('three.pdf | Canceled');
      expect(page.uploads().map(filename)).toEqual(['two.pdf']);
    });

    it('stops an upload and tells the service', async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf');
      const [upload] = page.uploads();

      await page.press('Cancel', page.row('one.pdf'));

      expect(upload.cancelled).toBe(true);
      expect(page.files()).toEqual(['one.pdf | Canceling']);
      expect(page.button('Canceling', page.row('one.pdf'))?.disabled).toBe(
        true,
      );
      await page.answer(
        'DELETE',
        operationPath(upload),
        endedOperation('canceled', { id: operationId(upload) }),
      );
      expect(page.files()).toEqual(['one.pdf | Canceled']);
      expect(page.commandError()).toBeNull();

      await page.press('Retry', page.row('one.pdf'));
      expect(operationId(page.uploads()[0])).not.toBe(operationId(upload));
    });

    it('waits for the end of work that stops later', async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf');
      const [upload] = page.uploads();
      const id = operationId(upload);

      await page.press('Cancel', page.row('one.pdf'));
      await page.answer(
        'DELETE',
        operationPath(upload),
        operation({
          id,
          status: 'cancel_requested',
          phase: 'canceling',
          cancellable: false,
        }),
      );
      expect(page.files()).toEqual(['one.pdf | Canceling']);

      await page.send({
        operation: endedOperation('canceled', { id }),
        source: null,
      });
      expect(page.files()).toEqual(['one.pdf | Canceled']);
    });

    it('asks for the state when the service does not take the cancellation', async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf');
      const [upload] = page.uploads();

      await page.press('Cancel', page.row('one.pdf'));
      await page.refuse(page.request('DELETE', operationPath(upload)), 409);
      await page.refuse(page.request('GET', operationPath(upload)));

      expect(page.files()).toEqual([
        'one.pdf | Cancellation status is unavailable. Retry status check. | Needs retry',
      ]);
      await page.press('Retry', page.row('one.pdf'));
      await page.answer(
        'DELETE',
        operationPath(upload),
        endedOperation('canceled', { id: operationId(upload) }),
      );
      expect(page.files()).toEqual(['one.pdf | Canceled']);
    });

    describe('the work on sources that were accepted', () => {
      const processing = (id: string) => source(id, { status: 'processing' });
      const canceled = (id: string) => source(id, { status: 'canceled' });

      async function cancel(name: string, operationOf: string): Promise<void> {
        await page.press('Cancel', page.row(name));
        await page.answer(
          'DELETE',
          `${SOURCES}/${name.replace('.pdf', '')}/processing`,
          operation({
            id: operationOf,
            status: 'cancel_requested',
            phase: 'canceling',
            cancellable: false,
          }),
        );
      }

      beforeEach(async () => {
        await page.open();
        await page.chooseAndUpload('one.pdf', 'two.pdf');
        const [one, two] = page.uploads();
        await page.reply(one, processing('one'));
        await page.reply(two, processing('two'));
        await page.answerSource(processing('two'));
        expect(page.activeSource()).toBe('two');
      });

      it('says that the active one is canceled when its work has ended', async () => {
        await cancel('two.pdf', 'work-two');
        expect(page.files()[1]).toBe('two.pdf | Canceling');

        await page.send({
          operation: endedOperation('canceled', { id: 'work-two' }),
          source: canceled('two'),
        });

        expect(page.files()[1]).toBe('two.pdf | Canceled');
        expect(page.sourceStatus()).toBe('Source preparation canceled');
      });

      it('goes on showing the active one while it cancels another', async () => {
        const [following] = page.streams.filter(({ open }) => open);

        await cancel('one.pdf', 'work-one');
        expect(page.files()[0]).toBe('one.pdf | Canceling');
        expect(following.open).toBe(true);
        await page.send({
          operation: endedOperation('canceled', { id: 'work-one' }),
          source: canceled('one'),
        });
        expect(page.files()).toEqual([
          'one.pdf | Canceled',
          'two.pdf | Uploaded',
        ]);

        await page.send(
          { operation: endedOperation('succeeded'), source: source('two') },
          following,
        );
        await page.answerSource(source('two'));
        expect(page.button('Cancel', page.row('two.pdf'))).toBeUndefined();
      });

      it('knows the end of a cancellation after the learner turned to another', async () => {
        await cancel('two.pdf', 'work-two');
        const ending = page.streams[page.streams.length - 1];
        await page.selectSource('one');
        await page.answerSource(processing('one'));

        await page.send(
          {
            operation: endedOperation('canceled', { id: 'work-two' }),
            source: canceled('two'),
          },
          ending,
        );

        expect(page.files()[1]).toBe('two.pdf | Canceled');
      });

      it('asks for the state when the events of a cancellation break off', async () => {
        await cancel('one.pdf', 'work-one');
        page.streams[page.streams.length - 1].events.error(new Error('lost'));
        await page.answer('GET', `${SOURCES}/one`, canceled('one'));

        expect(page.files()[0]).toBe('one.pdf | Canceled');
      });

      it('can be asked again when the end of a cancellation is not known', async () => {
        const unknown =
          'one.pdf | Cancellation status is unavailable. Retry status check. | Needs retry';
        await cancel('one.pdf', 'work-one');
        page.streams[page.streams.length - 1].events.error(new Error('lost'));
        await page.answer(
          'GET',
          `${SOURCES}/one`,
          source('one', { status: 'cancel_requested' }),
        );
        expect(page.files()[0]).toBe(unknown);

        await page.press('Retry', page.row('one.pdf'));
        await page.refuse(
          page.request('DELETE', `${SOURCES}/one/processing`),
        );
        await page.refuse(page.request('GET', `${SOURCES}/one`));
        expect(page.files()[0]).toContain('Needs retry');

        await page.press('Retry', page.row('one.pdf'));
        await page.answer(
          'DELETE',
          `${SOURCES}/one/processing`,
          endedOperation('canceled', { id: 'work-one' }),
        );
        await page.send({
          operation: endedOperation('canceled', { id: 'work-one' }),
          source: canceled('one'),
        });
        expect(page.files()[0]).toBe('one.pdf | Canceled');
      });

      it('no longer asks to try again once the end is known', async () => {
        await cancel('one.pdf', 'work-one');
        page.streams[page.streams.length - 1].events.error(new Error('lost'));
        await page.refuse(page.request('GET', `${SOURCES}/one`));
        expect(page.files()[0]).toContain('Needs retry');

        await page.selectSource('one');
        await page.answerSource(canceled('one'));

        expect(page.files()[0]).toBe('one.pdf | Canceled');
      });

      it('sends other files while a cancellation goes on', async () => {
        await cancel('one.pdf', 'work-one');

        await page.choose(file('three.pdf'));

        expect(page.button('Upload files')?.disabled).toBe(false);
      });

      it('offers no cancellation once the work is known to have ended', async () => {
        expect(page.button('Cancel', page.row('one.pdf'))).toBeDefined();

        await page.selectSource('one');
        await page.answerSource(source('one'));

        expect(page.files()[0]).toBe('one.pdf | Uploaded');
        expect(page.button('Cancel', page.row('one.pdf'))).toBeUndefined();
      });

      it('keeps the file when its work had ended before the cancellation', async () => {
        await page.press('Cancel', page.row('one.pdf'));
        await page.refuse(
          page.request('DELETE', `${SOURCES}/one/processing`),
          409,
          { message: 'The work has ended.' },
        );
        await page.answer('GET', `${SOURCES}/one`, source('one'));

        expect(page.files()[0]).toBe('one.pdf | Uploaded');
        expect(page.button('Cancel', page.row('one.pdf'))).toBeUndefined();
      });
    });
  });

  it('keeps a source out of the project that is chosen before it was read', async () => {
    await page.open(source('one'));
    TestBed.inject(SourceProcessingStore).refreshSource(appProject.id, 'one');
    const [read] = page.waiting('GET', `${SOURCES}/one`).slice(-1);
    const [chunks] = page.waiting('GET', `${SOURCES}/one/chunks`).slice(-1);
    await page.selectProject(secondAppProject.id);
    await page.answer('GET', `/projects/${secondAppProject.id}/sources`, {
      items: [],
    });

    await page.reply(read, source('one'));
    await page.reply(chunks, { items: [] });

    expect(page.sources()).toEqual([]);
  });

  describe('when the project changes during an upload', () => {
    let upload: TestRequest;

    beforeEach(async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf', 'two.pdf', 'three.pdf');
      upload = page.uploads()[0];
      await page.selectProject(secondAppProject.id);
      await page.answer('GET', `/projects/${secondAppProject.id}/sources`, {
        items: [],
      });
    });

    it('stops every upload and tells the service', async () => {
      expect(upload.cancelled).toBe(true);
      expect(page.uploads()).toEqual([]);
      expect(page.files()).toEqual([]);
      expect(page.sources()).toEqual([]);
      expect(page.commandError()).toBeNull();
      await page.answer(
        'DELETE',
        operationPath(upload),
        endedOperation('canceled', { id: operationId(upload) }),
      );
      expect(page.openStreams()).toEqual([]);
    });

    it('follows work it could not cancel until that can be done', async () => {
      const id = operationId(upload);
      await page.refuse(page.request('DELETE', operationPath(upload)));
      await page.answer(
        'GET',
        operationPath(upload),
        operation({ id, status: 'queued', phase: 'uploading' }),
      );
      expect(page.openStreams()).toEqual([`${operationPath(upload)}/events`]);

      await page.send({
        operation: operation({
          id,
          status: 'cancel_requested',
          phase: 'canceling',
          cancellable: false,
        }),
        source: null,
      });
      expect(page.openStreams()).toEqual([]);
      expect(page.sources()).toEqual([]);
    });

    it('uploads into the new project', async () => {
      await page.chooseAndUpload('four.pdf');

      const [request] = page.waiting(
        'POST',
        `/projects/${secondAppProject.id}/sources`,
      );
      expect(filename(request)).toBe('four.pdf');
    });
  });
});
