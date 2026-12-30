import { secondAppProject } from '../../../core/testing';
import {
  endedOperation,
  excerpt,
  operation,
  recording,
  source,
  transcript,
} from '../../testing/source-import.fixtures';
import {
  file,
  OPERATIONS,
  SourceImportPage,
  SOURCES,
} from '../../testing/source-import.page';

const processing = source('one', { status: 'processing', chunks_count: 0 });
const eventsOfOne = `${SOURCES}/one/source-operation/events`;

describe('The import panel shows one source', () => {
  let page: SourceImportPage;

  beforeEach(() => {
    page = new SourceImportPage();
  });

  describe('of the project', () => {
    it('opens the latest and reads its text', async () => {
      await page.open(source('one'), source('two'));
      await page.selectSource('one');
      await page.answerSource(source('one'), [excerpt('first')]);

      expect(page.sources()).toEqual(['one.pdf', 'two.pdf']);
      expect(page.activeSource()).toBe('one');
      expect(page.sourceStatus()).toBe('Ready to review');
      expect(page.excerpts()).toEqual(['Text first']);
      expect(page.openStreams()).toEqual([]);
    });

    it('takes the text away at once when another is chosen', async () => {
      await page.open(source('one'), source('two'));
      await page.selectSource('one');
      await page.answerSource(source('one'), [excerpt('first')]);

      await page.selectSource('two');
      expect(page.activeSource()).toBe('two');
      expect(page.excerpts()).toEqual([]);

      await page.answerSource(source('two'), [excerpt('second')]);
      expect(page.excerpts()).toEqual(['Text second']);
    });

    it('reads the active one again when it is chosen again', async () => {
      await page.open(source('one'));
      await page.selectSource('one');
      await page.answerSource(source('one', { filename: 'renamed.pdf' }), [
        excerpt('first'),
      ]);

      expect(page.sources()).toEqual(['renamed.pdf']);
      expect(page.excerpts()).toEqual(['Text first']);
    });

    it('shows more of a long text on request, and less of the next source', async () => {
      const long = Array.from({ length: 14 }, (_, index) =>
        excerpt(`${index}`),
      );
      await page.open(source('one'), source('two'));
      await page.selectSource('one');
      await page.answerSource(source('one'), long);
      expect(page.excerpts()).toHaveLength(6);

      await page.press('Show more');
      expect(page.excerpts()).toHaveLength(12);

      await page.selectSource('two');
      await page.answerSource(source('two'), long);
      expect(page.excerpts()).toHaveLength(6);
    });

    it('shows the one that was added after a check on the capture page', async () => {
      await page.open(source('known'));
      await page.finishCapture('captured');
      await page.answer('GET', SOURCES, {
        items: [source('captured'), source('known')],
      });
      await page.answerSource(source('captured'), [excerpt('checked')]);

      expect(page.activeSource()).toBe('captured');
      expect(page.sources()).toEqual(['captured.pdf', 'known.pdf']);
      expect(page.excerpts()).toEqual(['Text checked']);
    });

    it('starts anew with another project', async () => {
      await page.open(processing);
      expect(page.openStreams()).toEqual([eventsOfOne]);

      await page.selectProject(secondAppProject.id);
      expect(page.sources()).toEqual([]);
      expect(page.openStreams()).toEqual([]);

      const other = source('other', { project_id: secondAppProject.id });
      await page.answer('GET', `/projects/${secondAppProject.id}/sources`, {
        items: [other],
      });
      await page.answerSource(other);
      expect(page.activeSource()).toBe('other');
      expect(page.sources()).toEqual(['other.pdf']);
    });
  });

  describe('that is being processed', () => {
    it('follows the events to the end', async () => {
      await page.open(processing);
      expect(page.sourceStatus()).toBe('Preparing source evidence');
      expect(page.openStreams()).toEqual([eventsOfOne]);

      const partly = source('one', { status: 'processing', chunks_count: 1 });
      await page.send({
        operation: operation({ source_id: 'one' }),
        source: partly,
      });
      await page.answer('GET', `${SOURCES}/one/chunks`, {
        items: [excerpt('first')],
      });
      expect(page.excerpts()).toEqual(['Text first']);

      await page.send({
        operation: endedOperation('succeeded', { source_id: 'one' }),
        source: source('one'),
      });
      await page.answer('GET', `${SOURCES}/one/chunks`, {
        items: [excerpt('first'), excerpt('second')],
      });
      page.streams[0].events.complete();
      await page.settle();

      expect(page.sourceStatus()).toBe('Ready to review');
      expect(page.excerpts()).toEqual(['Text first', 'Text second']);
      expect(page.button('Retry source status')).toBeUndefined();
      expect(page.openStreams()).toEqual([]);
    });

    it.each(['ends before the work', 'breaks'])(
      'says so when the stream %s, and follows the same work again on request',
      async (what) => {
        await page.open(processing);
        await page.send({
          operation: operation({ id: 'operation-7', source_id: 'one' }),
          source: processing,
        });
        await page.answerSource(processing);

        const { events } = page.streams[0];
        if (what === 'breaks') {
          events.error(new Error('gone'));
        } else {
          events.complete();
        }
        await page.settle();
        expect(page.root.textContent).toContain(
          'We could not update the source status.',
        );
        await page.speak('zh-Hant');
        expect(page.root.textContent).toContain('無法更新教材狀態。');

        await page.press('重新取得教材狀態');
        expect(page.root.textContent).not.toContain('無法更新教材狀態。');
        expect(page.openStreams()).toEqual([
          `${OPERATIONS}/operation-7/events`,
        ]);
      },
    );

    it('reads the source again when the work is not known', async () => {
      await page.open(processing);
      page.streams[0].events.error(new Error('gone'));
      await page.settle();

      await page.press('Retry source status');
      expect(page.openStreams()).toEqual([]);
      await page.answerSource(processing);

      expect(page.openStreams()).toEqual([eventsOfOne]);
    });

    it('does not follow it any longer when another source is chosen', async () => {
      await page.open(processing, source('two'));
      const [stream] = page.streams;

      await page.selectSource('two');
      await page.answerSource(source('two'));
      expect(page.openStreams()).toEqual([]);
      await page.send(
        {
          operation: endedOperation('succeeded', { source_id: 'one' }),
          source: source('one'),
        },
        stream,
      );
      expect(page.activeSource()).toBe('two');

      await page.selectSource('one');
      await page.answerSource(processing);
      expect(page.openStreams()).toEqual([eventsOfOne]);
    });

    it('brings a file from its upload to its end', async () => {
      await page.open();
      await page.chooseAndUpload('one.pdf');
      const [upload] = page.uploads();
      const id = upload.request.headers.get('X-Cert-Prep-Operation-Id') ?? '';
      await page.reply(upload, processing);
      await page.answerSource(processing);

      expect(page.openStreams()).toEqual([`${OPERATIONS}/${id}/events`]);
      expect(page.button('Cancel', page.row('one.pdf'))).toBeDefined();

      await page.send({
        operation: endedOperation('succeeded', { id, source_id: 'one' }),
        source: source('one'),
      });
      expect(page.sourceStatus()).toBe('Ready to review');
      expect(page.button('Cancel', page.row('one.pdf'))).toBeUndefined();
    });

    describe('and has ended according to the events', () => {
      beforeEach(async () => {
        await page.open(processing, source('two'));
        await page.send({
          operation: endedOperation('succeeded', { source_id: 'one' }),
          source: source('one'),
        });
        page.streams[0].events.complete();
        await page.answerSource(source('one'));
      });

      it('stays ready while the list is read again', async () => {
        await page.readListAgain();
        expect(page.sourceStatus()).toBe('Ready to review');

        await page.answer('GET', SOURCES, {
          items: [source('one'), source('two')],
        });
        expect(page.sourceStatus()).toBe('Ready to review');
        expect(page.openStreams()).toEqual([]);
      });

      it('stays ready while another source is looked at', async () => {
        await page.selectSource('two');
        await page.answerSource(source('two'));

        await page.selectSource('one');
        expect(page.sourceStatus()).toBe('Ready to review');
      });
    });

    it('stops the work on request', async () => {
      await page.open(processing);
      await page.press('Cancel');
      expect(page.button('Cancel')?.disabled).toBe(true);
      await page.answer(
        'DELETE',
        `${SOURCES}/one/processing`,
        operation({
          status: 'cancel_requested',
          phase: 'canceling',
          cancellable: false,
        }),
      );
      // The second one lasts when the learner turns to another source.
      expect(page.openStreams()).toEqual([
        eventsOfOne,
        `${OPERATIONS}/operation-1/events`,
      ]);

      const canceled = source('one', { status: 'canceled', chunks_count: 0 });
      await page.send({
        operation: endedOperation('canceled', { source_id: 'one' }),
        source: canceled,
      });
      expect(page.sourceStatus()).toBe('Source preparation canceled');
    });

    it('starts work that failed again and follows it', async () => {
      const failed = source('one', {
        status: 'extraction_failed',
        chunks_count: 0,
      });
      await page.open(failed);
      await page.press('Retry source processing');
      await page.answer(
        'POST',
        `${SOURCES}/one/retry`,
        operation({ id: 'operation-8', source_id: 'one' }),
      );
      expect(page.openStreams()).toEqual([`${OPERATIONS}/operation-8/events`]);

      await page.send({
        operation: operation({ id: 'operation-8', source_id: 'one' }),
        source: processing,
      });
      expect(page.sourceStatus()).toBe('Preparing source evidence');
    });

    it('says why the work did not start again', async () => {
      await page.open(source('one', { status: 'extraction_failed' }));
      await page.press('Retry source processing');
      await page.refuse(page.request('POST', `${SOURCES}/one/retry`), 409, {
        message: 'There is other work.',
      });
      expect(page.commandError()).toBe('There is other work.');
      expect(page.openStreams()).toEqual([]);
    });
  });

  describe('that is a recording', () => {
    const spoken = recording('talk', { chunks_count: 2 });

    async function openRecording(): Promise<void> {
      await page.open(spoken, source('two'));
      await page.selectSource('talk');
      await page.answerSource(spoken, [transcript('a'), transcript('b')]);
    }

    it('keeps a corrected part of the transcript', async () => {
      await openRecording();
      const [part] = page.root.querySelectorAll('article');
      (part.querySelector('textarea') as HTMLTextAreaElement).value =
        'Corrected';
      await page.press('Save transcript', part);

      const request = page.request('PATCH', `${SOURCES}/talk/chunks/a`);
      expect(request.request.body).toEqual({ text: 'Corrected' });
      expect(page.button('Translate')?.disabled).toBe(true);
      await page.reply(
        request,
        transcript('a', {
          text: 'Corrected',
          translated_text: '譯文 a',
          translation_stale: true,
        }),
      );
      await page.answer('GET', `${SOURCES}/talk`, {
        ...spoken,
        filename: 'talk 2.mp3',
      });

      expect(page.excerpts()).toEqual(['Corrected', 'Text b']);
      expect(page.root.textContent).toContain('Translation needs updating.');
      expect(page.sources()[0]).toBe('talk 2.mp3');
      expect(page.button('Translate')?.disabled).toBe(false);
    });

    it('translates one part, or all that need it', async () => {
      await openRecording();
      await page.press('Translate');
      await page.answer(
        'POST',
        `${SOURCES}/talk/chunks/a/translation`,
        transcript('a', { translated_text: '譯文 a' }),
      );
      expect(page.root.textContent).toContain('譯文 a');

      await page.press('Translate unfinished segments');
      await page.answer('POST', `${SOURCES}/talk/translations`, {
        items: [transcript('b', { translated_text: '譯文 b' })],
      });
      expect(page.root.textContent).toContain('譯文 a');
      expect(page.root.textContent).toContain('譯文 b');
    });

    it('leaves the text of another source alone when the answer comes late', async () => {
      await openRecording();
      await page.press('Translate');
      const request = page.request(
        'POST',
        `${SOURCES}/talk/chunks/a/translation`,
      );

      await page.selectSource('two');
      await page.answerSource(source('two'), [excerpt('a')]);
      await page.reply(request, transcript('a', { text: 'Late' }));

      expect(page.excerpts()).toEqual(['Text a']);
    });
  });

  describe('of which the images can be cropped first', () => {
    const image = (name: string) => file(name, 'image/png');

    beforeEach(async () => {
      await page.open();
      await page.switchCropping();
    });

    it('asks for each image in turn and keeps the order of the files', async () => {
      await page.choose(image('a.png'), file('guide.pdf'), image('b.png'));
      expect(page.croppedImage()).toContain('Image 1 of 2');
      expect(page.files()).toEqual([]);
      expect((page.element('#sourceFiles') as HTMLInputElement).disabled).toBe(
        true,
      );

      await page.decideOnImage({
        type: 'crop-applied',
        file: image('a-cropped.png'),
      });
      expect(page.croppedImage()).toContain('Image 2 of 2');
      await page.decideOnImage({ type: 'keep-original-image' });

      expect(page.croppedImage()).toBeNull();
      expect(page.files()).toEqual([
        'a-cropped.png | Waiting to upload',
        'guide.pdf | Waiting to upload',
        'b.png | Waiting to upload',
      ]);
    });

    it('does not ask when there is no image', async () => {
      await page.choose(file('guide.pdf'));
      expect(page.croppedImage()).toBeNull();
      expect(page.files()).toEqual(['guide.pdf | Waiting to upload']);
    });

    it('sends what is added to running uploads after the last image', async () => {
      await page.choose(file('guide.pdf'));
      await page.press('Upload files');
      await page.choose(image('a.png'));
      expect(page.uploads()).toHaveLength(1);

      await page.decideOnImage({ type: 'keep-original-image' });

      expect(page.uploads()).toHaveLength(2);
      expect(page.files()).toEqual([
        'guide.pdf | Uploading',
        'a.png | Uploading',
      ]);
    });
  });
});
