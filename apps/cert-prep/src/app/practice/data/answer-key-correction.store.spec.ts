import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import { CORE_TEXTS, CURRENT_LANGUAGE, messageText } from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { AnswerKeyCorrectionStore } from './answer-key-correction.store';

describe('AnswerKeyCorrectionStore', () => {
  let api: Record<
    'updateQuestion' | 'regradePracticeQuestion' | 'listWrongAnswers',
    ReturnType<typeof vi.fn>
  >;
  let operations: OperationStore;
  let store: AnswerKeyCorrectionStore;
  const error = (): string | null => {
    const { error } = store.correctionOf('question-1');
    return error === null ? null : messageText(error);
  };

  beforeEach(() => {
    api = {
      updateQuestion: vi.fn().mockReturnValue(of({})),
      regradePracticeQuestion: vi
        .fn()
        .mockReturnValue(of({ regraded_attempts: 2 })),
      listWrongAnswers: vi.fn().mockReturnValue(of({ items: [] })),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject, secondAppProject]);
    projects.select(appProject.id);
    operations = TestBed.inject(OperationStore);
    store = TestBed.inject(AnswerKeyCorrectionStore);
  });

  it('replaces the answer, grades the attempts again and loads the mistakes', () => {
    store.correct('question-1', 'B');
    expect(store.correctionOf('question-1').saving).toBe(true);
    expect(store.correctionOf('question-2').saving).toBe(false);
    expect(store.saving()).toBe(true);
    TestBed.tick();

    const options = { signal: expect.any(AbortSignal) };
    expect(api.updateQuestion).toHaveBeenCalledWith(
      appProject.id,
      'question-1',
      { answer: 'B', answer_key_source: 'manual' },
      options,
    );
    expect(api.regradePracticeQuestion).toHaveBeenCalledWith(
      appProject.id,
      'question-1',
      options,
    );
    expect(api.listWrongAnswers).toHaveBeenCalledWith(appProject.id);
    expect(store.saving()).toBe(false);
    const message = () => store.correctionOf('question-1').message;
    expect(messageText(message() ?? '')).toBe(
      'The answer key is corrected, and 2 answers of yours graded again.',
    );

    store.clear('question-2');
    expect(message()).not.toBeNull();
    store.clear('question-1');
    expect(message()).toBeNull();
  });

  it('grades nothing again when the answer could not be replaced', () => {
    api.updateQuestion.mockReturnValue(
      throwError(() => ({ error: { message: 'Question update failed' } })),
    );

    store.correct('question-1', 'B');
    TestBed.tick();

    expect(api.regradePracticeQuestion).not.toHaveBeenCalled();
    expect(api.listWrongAnswers).not.toHaveBeenCalled();
    expect(error()).toBe('Question update failed');
    // Said once, in the form, and not above the page as well.
    expect(operations.error()).toBeNull();
    expect(store.correctionOf('question-1')).toMatchObject({
      saving: false,
      message: null,
    });
  });

  it('loads the mistakes also when the attempts could not be graded again', () => {
    api.regradePracticeQuestion.mockReturnValue(
      throwError(() => ({ error: { message: 'Regrade failed' } })),
    );

    store.correct('question-1', 'B');
    TestBed.tick();

    expect(api.listWrongAnswers).toHaveBeenCalledWith(appProject.id);
    expect(error()).toBe('Regrade failed');
  });

  it('keeps the reason of a failure, in the language on screen', () => {
    api.updateQuestion.mockReturnValue(throwError(() => ({ status: 0 })));

    store.correct('question-1', 'B');
    TestBed.tick();
    expect(error()).toBe(CORE_TEXTS.en.noConnection);

    // The next operation clears its own error, not the one kept here.
    operations.error.set(null);
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(error()).toBe(CORE_TEXTS['zh-Hant'].noConnection);
  });

  it('forgets nothing while it saves', () => {
    api.updateQuestion.mockReturnValue(new Subject());

    store.correct('question-1', 'B');
    store.clear();
    store.clear('question-1');

    expect(store.saving()).toBe(true);
  });

  it.each(['answer', 'error'])('drops a late %s after a switch of the project', (kind) => {
    const updated = new Subject<unknown>();
    api.updateQuestion.mockReturnValue(updated);
    store.correct('question-1', 'B');

    TestBed.inject(ProjectStore).select(secondAppProject.id);
    if (kind === 'answer') {
      updated.next({});
      updated.complete();
    } else {
      updated.error({ error: { message: 'Question update failed' } });
    }
    TestBed.tick();

    expect(store.corrections()).toEqual({});
    expect(operations.error()).toBeNull();
  });
});
