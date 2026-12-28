import { TestBed } from '@angular/core/testing';
import { CURRENT_LANGUAGE } from '../../core/domain';
import type { DownloadPhase } from '../domain';
import { LLMJobViewService } from './llm-job-view.service';

describe('LLMJobViewService', () => {
  let service: LLMJobViewService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(LLMJobViewService);
  });

  it('maps canonical model-download fields', () => {
    const view = service.toModelDownloadView(
      {
        id: 'job-1',
        model: 'qwen3.5:4b',
        status: 'waiting_for_user',
        phase: 'awaiting_consent',
        cancellable: true,
        detail: 'Confirm the runtime terms.',
        completed: 1,
        total: 4,
        error: null,
      },
      'running',
      { currentJobId: null, modelName: null },
    );

    expect(view).toEqual({
      jobId: 'job-1',
      model: 'qwen3.5:4b',
      phase: 'waiting_for_user',
      status: 'waiting_for_user',
      progress: 25,
      message: 'Confirm the runtime terms.',
      error: null,
      cancellable: true,
    });
  });

  it('words what it keeps in the language on screen', () => {
    const failure = service.errorMessage({});
    const download = service.startingDownload('qwen3.5:4b');
    const failedDownload = service.failedDownload(failure, null, 'qwen3.5:4b');
    const install = service.startingLLMEngineInstall('ollama_model');
    const failedInstall = service.failedLLMEngineInstall(
      'ollama_model',
      failure,
      null,
    );
    expect(download.message).toBe('Starting model download...');
    expect(install.message).toBe('Starting Ollama model installation...');
    expect(failedDownload.error).toBe('The model download did not complete.');

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');

    expect(download.message).toBe('準備下載模型…');
    expect(install.label).toBe('Ollama 模型');
    expect(install.message).toBe('準備安裝 Ollama 模型…');
    for (const failed of [failedDownload, failedInstall]) {
      expect(failed.message).toBe('模型沒有下載完成。');
      expect(failed.error).toBe('模型沒有下載完成。');
    }
  });

  it('ignores legacy response aliases', () => {
    const view = service.toModelDownloadView(
      {
        state: 'success',
        job_id: 'legacy-snake-id',
        jobId: 'legacy-camel-id',
        message: 'Legacy message',
        done: true,
        percent: 75,
        percentage: 80,
        downloaded_bytes: 8,
        total_bytes: 10,
      },
      'running',
      { currentJobId: 'current-job', modelName: 'qwen3.5:4b' },
    );

    expect(view.jobId).toBe('current-job');
    expect(view.phase).toBe('running');
    expect(view.status).toBe('running');
    expect(view.progress).toBeNull();
    expect(view.message).toBe('Model download is running.');
  });

  it.each([
    'waiting',
    'user_action_required',
    'complete',
    'completed',
    'done',
    'success',
    'error',
    'cancelled',
  ])('does not normalize the legacy %s status', (status) => {
    const view = service.toModelDownloadView(
      { id: 'job-1', status },
      'running',
      { currentJobId: null, modelName: 'qwen3.5:4b' },
    );

    expect(view.phase).toBe('running');
  });

  it.each<[string, DownloadPhase]>([
    ['queued', 'running'],
    ['running', 'running'],
    ['cancel_requested', 'cancel_requested'],
    ['canceled', 'canceled'],
    ['waiting_for_user', 'waiting_for_user'],
    ['succeeded', 'succeeded'],
    ['failed', 'failed'],
  ])('preserves the canonical %s status', (status, phase) => {
    const view = service.toModelDownloadView(
      { id: 'job-1', status },
      'running',
      { currentJobId: null, modelName: 'qwen3.5:4b' },
    );

    expect(view.phase).toBe(phase);
  });
});
